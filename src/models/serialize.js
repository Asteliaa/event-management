const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined))

const ref = (instance, alias, foreignKey) => {
  const loaded = instance[alias]
  if (loaded) return loaded.toJSON()
  const id = instance.get(foreignKey)
  return id === null || id === undefined ? undefined : String(id)
}

module.exports = { compact, ref }
