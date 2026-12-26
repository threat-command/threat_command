export type Vec3 = readonly [number, number, number];
/** x y z w */
export type Quat = readonly [number, number, number, number];
export type Rgb8 = readonly [number, number, number];
export interface W3dDiagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly offset?: number;
}
export interface W3dShader {
  depthCompare: number;
  depthMask: number;
  destBlend: number;
  priGradient: number;
  secGradient: number;
  srcBlend: number;
  texturing: number;
  detailColorFunc: number;
  detailAlphaFunc: number;
  alphaTest: number;
  postDetailColorFunc: number;
  postDetailAlphaFunc: number;
}
export interface W3dVertexMaterial {
  name: string;
  attributes: number;
  ambient: Rgb8;
  diffuse: Rgb8;
  specular: Rgb8;
  emissive: Rgb8;
  shininess: number;
  opacity: number;
  translucency: number;
  mapperArgs0: string;
  mapperArgs1: string;
}
export interface W3dTextureRef {
  name: string;
  info?: { attributes: number; animType: number; frameCount: number; frameRate: number };
}
export interface W3dStage {
  /** length 1 or triCount */
  textureIds: Uint32Array;
  /** 2 per vertex */
  texcoords?: Float32Array;
}
export interface W3dPass {
  /** 1 or vertexCount */
  vertexMaterialIds: Uint32Array;
  /** 1 or triCount */
  shaderIds: Uint32Array;
  /** RGBA per vertex */
  dcg?: Uint8Array;
  stages: W3dStage[];
}
export interface W3dMesh {
  name: string;
  container: string;
  /** container ? `${container}.${name}` : name */
  fullName: string;
  attributes: number;
  geometryType: number;
  isSkin: boolean;
  isHidden: boolean;
  isTwoSided: boolean;
  sortLevel: number;
  /** 3 per vertex; bone space for skins */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** 3 per triangle */
  triangleNormals: Float32Array;
  /** skins only */
  vertexBones?: Uint16Array;
  vertexMaterials: W3dVertexMaterial[];
  shaders: W3dShader[];
  textures: W3dTextureRef[];
  passes: W3dPass[];
  boundsMin: Vec3;
  boundsMax: Vec3;
}
export interface W3dPivot {
  name: string;
  /** -1 = none */
  parent: number;
  translation: Vec3;
  rotation: Quat;
  eulerAngles: Vec3;
}
export interface W3dHierarchy {
  name: string;
  pivots: W3dPivot[];
  center: Vec3;
}
export interface W3dHlodSubObject {
  boneIndex: number;
  name: string;
}
export interface W3dHlod {
  name: string;
  hierarchyName: string;
  lods: { maxScreenSize: number; subObjects: W3dHlodSubObject[] }[];
}
export interface W3dBox {
  name: string;
  attributes: number;
  center: Vec3;
  extent: Vec3;
}
/** Dense, decoded at read time with EA semantics; frames 0..numFrames-1. */
export interface W3dTrack {
  pivot: number;
  kind: 'translation' | 'rotation';
  /** 3 or 4 per frame */
  values: Float32Array;
  /** per frame: 1 if any channel covered it */
  defined: Uint8Array;
}
export interface W3dVisibilityTrack {
  pivot: number;
  /** per frame */
  visible: Uint8Array;
}
export interface W3dAnimation {
  name: string;
  hierarchyName: string;
  fullName: string;
  numFrames: number;
  frameRate: number;
  encoding: 'raw' | 'timecoded' | 'adaptiveDelta';
  tracks: W3dTrack[];
  visibility: W3dVisibilityTrack[];
}
export interface W3dFile {
  fileName: string;
  meshes: W3dMesh[];
  hierarchies: W3dHierarchy[];
  animations: W3dAnimation[];
  hlods: W3dHlod[];
  boxes: W3dBox[];
  diagnostics: W3dDiagnostic[];
  truncatedAt?: number;
}
