import { defineMessages, useT } from "@openkaldera/app-sdk";
import { en } from "./en";
import { id } from "./id";

export const ashfallMessages = defineMessages("app.ashfall", { en, id });
export const useAT = () => useT(ashfallMessages);
export type AT = ReturnType<typeof useAT>;
