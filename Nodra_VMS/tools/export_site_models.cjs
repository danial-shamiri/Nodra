// Export the same geometry that the dashboard renders as standalone glTF 2.0 models.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, '02-web', 'dashboard.js'), 'utf8');
const start = script.indexOf('function siteModelMesh(');
const end = script.indexOf('function mountSiteModel(', start);
if (start < 0 || end < 0) throw new Error('Dashboard mesh generator could not be located');
const buildMesh = vm.runInNewContext(script.slice(start, end) + '\nsiteModelMesh');

function linear(value) {
  return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
}

function writeModel(model, reference) {
  const mesh = buildMesh(model);
  const count = mesh.length * 3;
  const byteLength = count * 12;
  const binary = Buffer.alloc(byteLength * 2);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let offset = 0;
  for (const { points, color } of mesh) {
    for (const [x, y, z] of points) {
      for (const [axis, coordinate] of [x, y, z].entries()) {
        const value = Math.fround(coordinate);
        binary.writeFloatLE(value, offset);
        binary.writeFloatLE(linear(color[axis]), offset + byteLength);
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
        offset += 4;
      }
    }
  }
  const name = path.basename(reference, '.png');
  const gltf = {
    asset: { version: '2.0', generator: 'Nodra VMS' },
    extras: { reference: path.basename(reference), dimensions: 'Estimated from the reference illustration' },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0 }] }],
    materials: [{ name: 'Architectural palette', doubleSided: true, extensions: { KHR_materials_unlit: {} } }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [0, byteLength].map((byteOffset) => ({ buffer: 0, byteOffset, byteLength, target: 34962 })),
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
    ],
  };
  const json = Buffer.from(JSON.stringify(gltf));
  const aligned = (json.length + 3) & ~3;
  const header = Buffer.alloc(20);
  const binHeader = Buffer.alloc(8);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + aligned + binHeader.length + binary.length, 8);
  header.writeUInt32LE(aligned, 12);
  header.write('JSON', 16);
  binHeader.writeUInt32LE(binary.length, 0);
  binHeader.write('BIN\0', 4);
  const output = Buffer.concat([header, json, Buffer.alloc(aligned - json.length, 32), binHeader, binary]);
  fs.writeFileSync(path.join(root, '06-design', reference.replace(/\.png$/, '.glb')), output);
}

for (let floor = 1; floor <= 10; floor++) {
  writeModel(String(floor), 'model-01/nodra-' + String(floor).padStart(2, '0') + '.png');
}
writeModel('factory', 'nodra-factory.png');
