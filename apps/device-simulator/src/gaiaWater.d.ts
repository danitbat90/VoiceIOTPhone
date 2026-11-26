export interface GaiaWaterHandle {
  tap(nx: number, ny: number): void;
  turn(deltaDegrees: number): void;
  setEnabled(nextEnabled: boolean): void;
  destroy(): void;
}

export function attachGaiaWater(
  canvas: HTMLCanvasElement,
  surface: HTMLElement,
  rippleEl: HTMLElement | null,
): GaiaWaterHandle;
