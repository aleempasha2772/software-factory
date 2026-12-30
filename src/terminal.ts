import { createInterface } from "node:readline/promises";

// Asks the user one question. Fails clearly when the input is closed, instead of waiting forever.
export async function question(text: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<never>((_, reject) => rl.once("close", () => reject(new Error("Cancelled. Nothing was changed."))));
  try {
    return (await Promise.race([rl.question(text), closed])).trim();
  } finally {
    rl.close();
    closed.catch(() => {}); // closing after an answer is normal
  }
}

// Finds the choice for "1", "2" and so on
export const pick = <T>(list: T[], answer: string): T | undefined =>
  /^\d+$/.test(answer) ? list[Number(answer) - 1] : undefined;
