import { Extension, InputRule } from '@tiptap/core';

/** Typing $x^2$ turns into inline math (the Mathematics extension's own rule uses $$…$$). */
export const InlineMathShortcut = Extension.create({
  name: 'inlineMathShortcut',
  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^$\\])\$([^$\n]+)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1];
          const type = state.schema.nodes.inlineMath;
          if (!latex || !type) return null;
          // The match may include one leading character that isn't part of the formula.
          const start = range.to - latex.length - 2;
          state.tr.replaceWith(start, range.to, type.create({ latex }));
        },
      }),
    ];
  },
});
