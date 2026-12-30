import type { Node } from "web-tree-sitter";

// Small helpers for walking a tree-sitter syntax tree
export const kids = (n: Node | null | undefined): Node[] => (n?.namedChildren ?? []).filter((c): c is Node => !!c);
export const all = (n: Node | null | undefined, ...types: string[]): Node[] =>
  (n?.descendantsOfType(types) ?? []).filter((c): c is Node => !!c);
export const lineOf = (n: Node) => n.startPosition.row + 1;
