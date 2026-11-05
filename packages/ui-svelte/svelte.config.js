import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// Read by svelte-check and by the Vite plugin in the package's tests. The apps compile these
// components with their own preprocessors, which handle the same `<style lang="scss">`.
export default {
    preprocess: vitePreprocess(),
    compilerOptions: { runes: true },
};
