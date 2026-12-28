import { S3Client, CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, GetObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getSignedUrl as cfSign } from "@aws-sdk/cloudfront-signer";
import { Upload } from "@aws-sdk/lib-storage";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { config } from "../config";
import type { Part, Storage } from "./index";

export class S3Storage implements Storage {
  private s3 = new S3Client({
    region: config.S3_REGION, endpoint: config.S3_ENDPOINT, forcePathStyle: !!config.S3_ENDPOINT,
    // Browsers PUT parts straight to presigned URLs, so do not demand SDK-computed checksums.
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
  });
  private get Bucket() { if (!config.S3_BUCKET) throw new Error("S3_BUCKET is required when STORAGE_DRIVER=s3"); return config.S3_BUCKET; }

  async createMultipart(Key: string, ContentType: string) {
    const r = await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.Bucket, Key, ContentType }));
    return r.UploadId!;
  }
  partUrl(Key: string, UploadId: string, PartNumber: number) {
    return getSignedUrl(this.s3, new UploadPartCommand({ Bucket: this.Bucket, Key, UploadId, PartNumber }), { expiresIn: 3600 });
  }
  async listParts(Key: string, UploadId: string) {
    const out: Part[] = []; let marker: string | undefined;
    do {
      const r = await this.s3.send(new ListPartsCommand({ Bucket: this.Bucket, Key, UploadId, PartNumberMarker: marker }));
      for (const p of r.Parts ?? []) out.push({ n: p.PartNumber!, etag: p.ETag!, size: p.Size! });
      marker = r.IsTruncated ? r.NextPartNumberMarker : undefined;
    } while (marker);
    return out;
  }
  async completeMultipart(Key: string, UploadId: string, parts: Part[]) {
    await this.s3.send(new CompleteMultipartUploadCommand({ Bucket: this.Bucket, Key, UploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.n, ETag: p.etag })) } }));
  }
  async abortMultipart(Key: string, UploadId: string) { await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.Bucket, Key, UploadId })); }
  async signedGet(Key: string, o: { downloadAs?: string } = {}) {
    if (config.CLOUDFRONT_URL && config.CLOUDFRONT_KEY_PAIR_ID && config.CLOUDFRONT_PRIVATE_KEY && !o.downloadAs) {
      // Expiry is rounded so repeat views within the window share one URL, and therefore the browser cache.
      const ttl = config.SIGNED_URL_TTL * 1000;
      return cfSign({
        url: `${config.CLOUDFRONT_URL}/${Key}`, keyPairId: config.CLOUDFRONT_KEY_PAIR_ID, privateKey: config.CLOUDFRONT_PRIVATE_KEY.replace(/\\n/g, "\n"),
        dateLessThan: new Date(Math.ceil(Date.now() / ttl) * ttl + ttl).toISOString(),
      });
    }
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.Bucket, Key, ResponseContentDisposition: o.downloadAs ? `attachment; filename*=UTF-8''${encodeURIComponent(o.downloadAs)}` : undefined }), { expiresIn: config.SIGNED_URL_TTL });
  }
  async put(Key: string, body: Buffer | { file: string }, ContentType: string) {
    await new Upload({ client: this.s3, params: { Bucket: this.Bucket, Key, ContentType, Body: Buffer.isBuffer(body) ? body : fs.createReadStream(body.file), CacheControl: "private, max-age=86400" } }).done();
  }
  async read(Key: string) { return (await this.s3.send(new GetObjectCommand({ Bucket: this.Bucket, Key }))).Body as Readable; }
  async fetchTo(Key: string, file: string) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.Bucket, Key }));
    await pipeline(r.Body as Readable, fs.createWriteStream(file));
  }
  async remove(ks: string[]) {
    for (let i = 0; i < ks.length; i += 1000)
      await this.s3.send(new DeleteObjectsCommand({ Bucket: this.Bucket, Delete: { Objects: ks.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } }));
  }
}
