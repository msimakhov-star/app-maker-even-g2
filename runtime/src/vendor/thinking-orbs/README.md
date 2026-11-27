# thinking-orbs (vendored engine)

Copied from https://github.com/Jakubantalik/thinking-orbs (npm `thinking-orbs` 0.3.1),
commit de85557ca220332586d070d8788c0e1d6e877a0d, under the MIT licence in `LICENSE`.

Only the pure-TypeScript geometry is here: `engine/*.ts` and `presets.ts`, plus `types.ts`
cut down to the two engine types. The React component and `engine/index.ts` are left out.
Each file only gained a `@ts-nocheck` first line (this repo's tsconfig is stricter). The files are unchanged otherwise, so a newer version can be copied over them.
