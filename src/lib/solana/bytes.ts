/** 64-bit helpers that work with the browser's Buffer, which has no readBigUInt64LE / writeBigUInt64LE. */
export function u64le(v: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(Number(v & BigInt(0xffffffff)), 0);
  b.writeUInt32LE(Number((v >> BigInt(32)) & BigInt(0xffffffff)), 4);
  return b;
}

export function readU64le(b: Uint8Array, offset: number): bigint {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  return BigInt(buf.readUInt32LE(offset)) | (BigInt(buf.readUInt32LE(offset + 4)) << BigInt(32));
}
