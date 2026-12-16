import type { WebGLRenderer } from "three";

// Reuse the actual rendering context so unsupported devices fall back
// without allocating an extra WebGL context for a capability probe.
export function createRenderer(Renderer: typeof WebGLRenderer, alpha: boolean) {
	const canvas = document.createElement("canvas");
	const options = {
		antialias: true,
		alpha,
		powerPreference: "low-power",
	} as const;
	const context = canvas.getContext(
		"webgl2",
		options,
	) as WebGL2RenderingContext | null;
	if (!context) return null;
	return new Renderer({ ...options, canvas, context });
}
