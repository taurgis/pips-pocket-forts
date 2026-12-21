export function disposeObject(root, { disposeTextures = true } = {}) {
  const geometries = new Set();
  const materials = new Set();
  const textures = disposeTextures ? new Set() : null;
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of list) {
      materials.add(material);
      if (textures) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && value.userData?.shared !== true) textures.add(value);
        }
      }
    }
  });
  geometries.forEach((item) => item.dispose());
  materials.forEach((item) => item.dispose());
  textures?.forEach((item) => item.dispose());
  return { geometries, materials, textures };
}
