export type Logger = (entry: Record<string, unknown>) => void;

export const jsonLogger: Logger = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }));
