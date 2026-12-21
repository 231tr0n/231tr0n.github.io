import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';
import { normalizePath, perEnvironmentPlugin } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { visualizer } from 'rollup-plugin-visualizer';
import pkg from './package.json' with { type: 'json' };

const SITE_URL = pkg.url;

const isBasePath = (value: string): value is '' | `/${string}` =>
	value === '' || (value.startsWith('/') && !value.endsWith('/'));

const getBasePath = (isDev: boolean): '' | `/${string}` => {
	const rawBase = isDev ? '' : (process.env['BASE_PATH'] ?? '');
	if (!isBasePath(rawBase)) {
		throw new Error(
			`BASE_PATH must be empty or start with '/' and not end with '/', got: ${rawBase}`
		);
	}
	return rawBase;
};

// ace-code ships CommonJS build directives ("no use strict", "include loader_build")
// that only its own build tooling understands. Rolldown cannot preserve them and
// warns on every build, so ignore warnings for those directives only.
const isKnownAceDirectiveWarning = (id: string | undefined): boolean =>
	id?.includes('node_modules/ace-code/') ?? false;

export default defineConfig(({ command, isPreview }) => ({
	define: {
		__SITE_URL__: JSON.stringify(SITE_URL)
	},
	build: {
		rolldownOptions: {
			onLog(level, log, defaultHandler) {
				const file = log.id ?? log.ids?.[0] ?? log.loc?.file;
				if (log.code === 'MODULE_LEVEL_DIRECTIVE' && isKnownAceDirectiveWarning(file)) {
					return;
				}
				defaultHandler(level, log);
			}
		}
	},
	plugins: [
		sveltekit({
			preprocess: vitePreprocess(),
			compilerOptions: {
				// Force runes mode for the project, except for libraries.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ precompress: true, fallback: '404.html' }),
			paths: {
				base: getBasePath(command === 'serve' && isPreview !== true)
			}
		}),
		svelteTesting(),
		// Only visualize the client bundle; SSR and service-worker builds would overwrite stats.html.
		perEnvironmentPlugin('visualizer-client', (environment) =>
			environment.name === 'client' ? visualizer() : false
		),
		{
			name: 'static-watch',
			configureServer(server) {
				const publicDir = `${normalizePath(server.config.publicDir)}/`;
				const reload = (path: string) => {
					if (normalizePath(path).startsWith(publicDir)) {
						server.ws.send({ type: 'full-reload' });
					}
				};
				server.watcher.on('change', reload);
				server.watcher.on('add', reload);
				server.watcher.on('unlink', reload);
			}
		}
	],
	test: {
		expect: { requireAssertions: true },
		coverage: {
			provider: 'v8',
			reportsDirectory: './coverage',
			reporter: ['text', 'html', 'lcov'],
			include: ['src/**/*.{ts,js,svelte}', 'static/resources/snippets/**/*.js'],
			exclude: [
				'src/**/*.d.ts',
				'src/**/*.spec.ts',
				'src/**/*.svelte.spec.ts',
				'src/test/**',
				'src/lib/types/**'
			]
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.dom.spec.ts']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					environment: 'jsdom',
					setupFiles: ['./src/test/setup.ts'],
					include: ['src/**/*.svelte.spec.ts', 'src/**/*.dom.spec.ts']
				}
			}
		]
	}
}));
