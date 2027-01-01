import { blendMode } from './blendModes';
import { TEX_H, TEX_W } from './config';
import type { Layer, LayerStack } from './layers';

/**
 * Export = the layer canvases exactly as painted.
 *
 * WHY no colour processing: the game applies each part's CompositionMethod
 * itself when it puts makeup on the skin. The preview only *emulates* that,
 * so the texture must stay untouched or the blend would be applied twice.
 */
export function layerBlob(layer: Layer): Promise<Blob | null> {
  return new Promise((resolve) => layer.canvas.toBlob(resolve, 'image/png'));
}

/** File name carries the CompositionMethod (m0..m4) for the .package writer. */
export function layerFileName(layer: Layer): string {
  return `${layer.id}_m${layer.method}.png`;
}

export function hasPaint(layer: Layer): boolean {
  if (layer.canvas.width === 1) return false; // never painted
  const d = layer.ctx.getImageData(0, 0, TEX_W, TEX_H).data;
  for (let i = 3; i < d.length; i += 16) if (d[i]) return true;
  return false;
}

function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Download every painted layer plus a manifest describing them. Empty layers
 * are skipped: each layer becomes its own CAS part, and an empty one would
 * just be a blank item in game.
 */
export async function exportAll(stack: LayerStack): Promise<number> {
  stack.flush();
  const painted = stack.layers.filter(hasPaint);
  for (const layer of painted) {
    const blob = await layerBlob(layer);
    if (blob) download(blob, layerFileName(layer));
  }
  const manifest = {
    texture: { width: TEX_W, height: TEX_H },
    layers: painted.map((l) => ({
      id: l.id,
      name: l.name,
      file: layerFileName(l),
      compositionMethod: l.method,
      blend: blendMode(l.method).name,
    })),
  };
  download(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), 'manifest.json');
  return painted.length;
}
