const encoder = new TextEncoder()
// A byte-order mark is content here: tests compare it like any other character.
const decoder = new TextDecoder("utf-8", { ignoreBOM: true })

export function bytes(text: string): Uint8Array {
  return encoder.encode(text)
}

export function text(data: Uint8Array): string {
  return decoder.decode(data)
}
