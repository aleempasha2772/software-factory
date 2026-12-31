// "exact" was read from the code, "guess" may be wrong, "confirmed" was checked by a person
export type Status = "exact" | "guess" | "confirmed";
export interface Item { id: string; kind: string; name: string; module: string; path: string; line: number; text?: string; status?: Status }
export interface Link { from: string; to: string; kind: string; path: string; line: number; status: Status; why?: string }
export interface CodeMap { items: Item[]; links: Link[]; unclear: string[] }
