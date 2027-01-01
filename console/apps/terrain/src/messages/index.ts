import { defineMessages, useT } from "@openkaldera/app-sdk";
import { en } from "./en";
import { id } from "./id";

export const terrainMessages = defineMessages("app.terrain", { en, id });
export const useTT = () => useT(terrainMessages);
export type TT = ReturnType<typeof useTT>;
