// Growth is relative to a field's own selected bibliography. The floor
// keeps an uncharted range visible and the latest edition exactly intact.
export function fieldGrowth(years: readonly number[], through: number) {
	const count = years.filter((year) => year <= through).length;
	return {
		count,
		lift: years.length ? 0.21 + 0.79 * Math.sqrt(count / years.length) : 1,
	};
}

// Elevations are relative to the coastline, including during the transient
// stepped survey cut. Keep in sync with the vertex functions below.
export function surveyHeight(
	height: number,
	datum: number,
	lift: number,
	blend: number,
) {
	if (height <= datum) return height;
	const rock = (height - datum) * lift;
	const band = rock / 0.42;
	const step = Math.floor(band);
	const f = Math.max(0, Math.min(1, (band - step - 0.8) * 5));
	const amount = 4 * blend * (1 - blend);
	return (
		datum +
		rock +
		amount * (0.42 * (step + f * f * (3 - 2 * f)) - rock + 0.14 * rock)
	);
}

export const surveyVertex = `
	uniform vec3 uplift;
	uniform float contourMode, datum;
	float surfaceHeight(float height, vec3 weights) {
		if(height <= datum) return height;
		float rock = (height-datum) * dot(uplift,weights);
		float band = rock / .42;
		float stepped = floor(band) + smoothstep(.80,1.,fract(band));
		return datum + mix(rock, stepped*.42 + .14*rock, 4.*contourMode*(1.-contourMode));
	}
`;

export const horizonSample = `
	uniform sampler2D horizon;
	uniform vec3 uplift;
	uniform float datum;
	vec4 sampleGround(vec2 coordinates){
		vec2 pixel = 1. / vec2(textureSize(horizon,0));
		return textureLod(horizon,.5 + (coordinates/vec2(34.,28.)) * (1.-pixel),0.);
	}
	float heightAt(vec2 coordinates) {
		vec4 packedHeight = sampleGround(coordinates);
		float y = dot(packedHeight.rg,vec2(256.,1.))*(255./8192.);
		vec3 weights = vec3(packedHeight.ba, max(0.,1.-packedHeight.b-packedHeight.a));
		return y <= datum ? y : datum + (y-datum)*dot(weights,uplift);
	}
`;

// One normalized texture covers all seasons. The last two channels store
// a partition of the relief so the shadow caster rises with its receiver.
export function horizonMap(heights: Float32Array, weights: Float32Array) {
	const data = new Uint8Array(4 * heights.length);
	for (let i = 0; i < heights.length; i++) {
		const h = Math.round(Math.max(0, Math.min(65535, heights[i] * 8192)));
		data[i * 4] = h >> 8;
		data[i * 4 + 1] = h & 255;
		data[i * 4 + 2] = Math.round(255 * weights[i * 3]);
		data[i * 4 + 3] = Math.round(255 * weights[i * 3 + 1]);
	}
	return data;
}
