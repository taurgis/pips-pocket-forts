import { Group } from 'three';

/** Small Unity-inspired lifecycle: entities own an Object3D and update components. */
export class Entity {
  constructor(name = 'Entity') {
    this.name = name;
    this.object = new Group();
    this.object.name = name;
    this.components = [];
    this.disposed = false;
  }

  addComponent(component) {
    component.entity = this;
    this.components.push(component);
    component.awake?.(this);
    return component;
  }

  removeComponent(component) {
    const index = this.components.indexOf(component);
    if (index < 0) return;
    this.components.splice(index, 1);
    component.destroy?.();
    component.entity = null;
  }

  update(dt, elapsed) {
    if (this.disposed) return;
    for (const component of this.components) component.update?.(dt, elapsed);
  }

  dispose() {
    if (this.disposed) return;
    for (const component of [...this.components].reverse()) component.destroy?.();
    this.components.length = 0;
    this.object.removeFromParent();
    this.disposed = true;
  }
}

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
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    }
  });
  geometries.forEach((item) => item.dispose());
  materials.forEach((item) => item.dispose());
  textures?.forEach((item) => item.dispose());
  return { geometries, materials, textures };
}
