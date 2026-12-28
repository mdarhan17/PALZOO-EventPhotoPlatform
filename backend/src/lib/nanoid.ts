import { randomInt } from "node:crypto";
const ABC = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o/1/l/i: these get read aloud
export const customAlphabet = (n: number) => () => Array.from({ length: n }, () => ABC[randomInt(ABC.length)]).join("");
