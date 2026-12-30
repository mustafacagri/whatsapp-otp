/** What the cache holds under this key, made on first use. */
export const cached = <Key, Value extends object>(cache: Map<Key, Value>, key: Key, create: () => Value): Value => {
  const known = cache.get(key)

  if (known !== undefined) return known

  const created = create()

  cache.set(key, created)

  return created
}
