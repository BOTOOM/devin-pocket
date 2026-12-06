export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_PROMPT_IMAGES = 8;
// Leave room for base64 and JSON-RPC overhead under the ACP SDK's 32 MiB NDJSON limit.
export const MAX_PROMPT_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_WS_PAYLOAD_BYTES = Math.ceil(MAX_PROMPT_IMAGE_BYTES / 3) * 4 + 2 * 1024 * 1024;

export function base64ByteLength(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}
