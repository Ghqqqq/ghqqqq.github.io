import { defineCollection, z } from "astro:content";
import type { icons as lucideIcons } from "@iconify-json/lucide/icons.json";
import type { icons as simpleIcons } from "@iconify-json/simple-icons/icons.json";
import { file, glob } from "astro/loaders";

const other = defineCollection({
	loader: glob({ base: "src/content/other", pattern: "**/*.{md,mdx}" }),
});

const lucideIconSchema = z.object({
	type: z.literal("lucide"),
	name: z.custom<keyof typeof lucideIcons>(),
});

const simpleIconSchema = z.object({
	type: z.literal("simple-icons"),
	name: z.custom<keyof typeof simpleIcons>(),
});

const quickInfo = defineCollection({
	loader: file("src/content/info.json"),
	schema: z.object({
		id: z.number(),
		icon: z.union([lucideIconSchema, simpleIconSchema]),
		text: z.string(),
	}),
});

const socials = defineCollection({
	loader: file("src/content/socials.json"),
	schema: z.object({
		id: z.number(),
		icon: z.union([lucideIconSchema, simpleIconSchema]),
		text: z.string(),
		link: z.string().url().optional(),
	}),
});

const awards = defineCollection({
	loader: file("src/content/awards.json"),
	schema: z.object({
		id: z.number(),
		title: z.string(),
		meta: z.string().optional(),
		year: z.number().optional(),
	}),
});

const fieldLog = defineCollection({
	loader: file("src/content/field-log.json"),
	schema: z.object({
		id: z.string(),
		date: z.string().regex(/^\d{4}(?:\.(?:0[1-9]|1[0-2]))?$/),
		kind: z.enum(["position", "paper", "award", "talk", "news"]),
		text: z.string(),
		href: z
			.string()
			.refine(
				(value) => /^\/(?!\/)/.test(value) || /^https?:\/\//.test(value),
				"Use a site path or an HTTP(S) URL",
			)
			.optional(),
	}),
});

const experience = defineCollection({
	loader: file("src/content/experience.json"),
	schema: z.object({
		id: z.number(),
		title: z.string(),
		organization: z.string(),
		period: z.string(),
		logo: z.enum(["tencent", "analemma", "ernie"]).optional(),
		description: z.string().optional(),
		outcomes: z.array(z.string()).optional(),
	}),
});

const serviceTeaching = defineCollection({
	loader: file("src/content/service-teaching.json"),
	schema: z.object({
		id: z.number(),
		title: z.string(),
		meta: z.string(),
		kind: z.enum(["service", "teaching", "talk"]),
		notePrefix: z.string().optional(),
		noteLinkLabel: z.string().optional(),
		noteLink: z.string().url().optional(),
		noteSuffix: z.string().optional(),
	}),
});

const publications = defineCollection({
	loader: glob({ base: "src/content/publications", pattern: "**/*.{md,mdx}" }),
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			description: z.string(),
			venue: z.string(),
			venueShort: z.string().optional(),
			status: z
				.enum(["conference", "journal", "submitted", "preprint"])
				.optional(),
			year: z.number(),
			authors: z.string(),
			createdAt: z.coerce.date(),
			selected: z.boolean().optional(),
			homepageCategory: z
				.enum([
					"agent-llm-alignment",
					"recommendation-bidding",
					"reinforcement-learning-bandits",
				])
				.optional(),
			lineage: z
				.object({
					label: z.string(),
					text: z.string(),
					sourceTitle: z.string(),
					sourceId: z.string(),
				})
				.optional(),
			image: image().optional(),
			link: z.string().url().optional(),
		}),
});

const projects = defineCollection({
	loader: glob({ base: "src/content/projects", pattern: "**/*.{md,mdx}" }),
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			titleLines: z
				.array(z.object({ text: z.string(), italic: z.boolean().optional() }))
				.optional(),
			tagline: z.string(),
			kind: z.string(),
			description: z.string(),
			summary: z.string(),
			date: z.coerce.date(),
			image: image().optional(),
			thumbnail: image().optional(),
			thumbnailAlt: z.string().optional(),
			thumbnailCaption: z.string().optional(),
			screenshots: z.enum(["codex-overleaf"]).optional(),
			github: z
				.string()
				.regex(/^[\w.-]+\/[\w.-]+$/)
				.optional(),
			status: z.object({ value: z.string(), label: z.string() }),
			spec: z.array(
				z.object({
					label: z.string(),
					value: z.string(),
					href: z.string().url().optional(),
					note: z.string().optional(),
				}),
			),
			links: z.array(z.object({ label: z.string(), href: z.string().url() })),
		}),
});

export const collections = {
	fieldLog,
	awards,
	experience,
	serviceTeaching,
	publications,
	projects,
	other,
	quickInfo,
	socials,
};
