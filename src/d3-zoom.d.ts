declare module "d3-zoom" {
  export interface ZoomTransform {
    readonly x: number;
    readonly y: number;
    readonly k: number;
    apply(point: [number, number]): [number, number];
    scale(k: number): ZoomTransform;
    translate(x: number, y: number): ZoomTransform;
  }
  export const zoomIdentity: ZoomTransform;
}
