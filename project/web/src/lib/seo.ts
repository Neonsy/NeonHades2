export type Breadcrumb = {
    name: string;
    href: string;
};

export type SeoPageType = 'WebPage' | 'Article' | 'CollectionPage' | 'ItemPage';

export const SITE_SOCIAL_IMAGE = '/og/social-preview.png';

type SocialImage = {
    alt: string;
    height: number;
    path: string;
    type: 'image/png';
    width: number;
};

const SOCIAL_IMAGE = {
    path: SITE_SOCIAL_IMAGE,
    type: 'image/png',
    alt: 'NeonHades2 social preview with a teal and violet guide codex, route line, and search ring.',
} as const satisfies Omit<SocialImage, 'height' | 'width'>;

export function socialImageFor(): SocialImage {
    return { ...SOCIAL_IMAGE, width: 1200, height: 630 };
}

export function absoluteUrl(path: string, site: URL): string {
    return new URL(path, site).href;
}

export function titleForMetadata(title: string): string {
    const topic = title.replaceAll(/\s+/gu, ' ').trim();
    const contextualTitle = /\bHades (?:II|2)\b/u.test(topic) ? topic : `${topic} | Hades II`;
    const brandedTitle = `${contextualTitle} | NeonHades2`;
    if (brandedTitle.length <= 60) {
        return brandedTitle;
    }
    if (contextualTitle.length <= 60) {
        return contextualTitle;
    }
    if (topic.includes(' · ')) {
        const shortened = `${topic.split(' · ')[0]} | Hades II`;
        if (shortened.length <= 60) {
            return shortened;
        }
    }
    return contextualTitle;
}

export function descriptionForMetadata(value: string, maximumLength = 160): string {
    const compact = value.replaceAll(/\s+/gu, ' ').trim();
    if (compact.length > maximumLength) {
        throw new Error(`Metadata description exceeds ${maximumLength} characters: ${compact}`);
    }
    return compact;
}

export function safeJsonLd(value: unknown): string {
    return JSON.stringify(value).replaceAll('<', '\\u003c');
}
