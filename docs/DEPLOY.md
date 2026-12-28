# Deploying

1. **MongoDB Atlas**: create a cluster and user, allow your server's address, set `MONGODB_URI`.
2. **S3**: create a private bucket (block all public access) in ap-south-1. Apply `infrastructure/s3-cors.json` with your domain, and the lifecycle rule:

```bash
aws s3api put-bucket-cors --bucket BUCKET --cors-configuration "{\"CORSRules\": $(cat infrastructure/s3-cors.json)}"
aws s3api put-bucket-lifecycle-configuration --bucket BUCKET --lifecycle-configuration file://infrastructure/s3-lifecycle.json
```

   Give the server an IAM role with GetObject, PutObject, DeleteObject, AbortMultipartUpload and ListMultipartUploadParts on that bucket. Set `STORAGE_DRIVER=s3` and `S3_BUCKET`.
3. **CloudFront** (optional): origin access control to the bucket, a key group for signed URLs, then the three `CLOUDFRONT_*` values. Downloads of originals still use S3 directly.
4. **Secrets**: `openssl rand -hex 32` for each of `JWT_SECRET`, `BIOMETRIC_KEY` and `AI_SERVICE_TOKEN`. In production the API refuses to start with the development values, without `COOKIE_SECURE=true`, or without `SMTP_URL`.
5. **Build and run**:

```bash
npm ci && npm run build
NODE_ENV=production node backend/dist/server.js     # behind nginx, see infrastructure/nginx.conf
```

   Serve `frontend/dist` and `/api` from the same domain over HTTPS. Keep the AI service on the private network.
6. **Before launch**: replace the testimonials, set prices, read PRIVACY.md, and never run the seed against production.
