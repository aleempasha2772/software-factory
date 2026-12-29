export interface Item { id: string; kind: string; name: string; module: string; path: string; line: number }
export interface Link { from: string; to: string; kind: string; path: string; line: number; status: "exact" | "guess" }
export interface CodeMap { items: Item[]; links: Link[]; unclear: string[] }
