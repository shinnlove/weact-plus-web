export class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  key(index: number) {
    return Array.from(this.data.keys())[index] ?? null
  }
  clear() {
    this.data.clear()
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}
