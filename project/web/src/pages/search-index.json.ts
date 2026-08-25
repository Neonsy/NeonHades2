import type { APIRoute } from 'astro';
import { serializedSearch } from '../lib/guide-search';

export const GET: APIRoute = () =>
    new Response(serializedSearch, {
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
        },
    });
