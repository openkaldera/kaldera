import { defineMessages, useT } from "@openkaldera/app-sdk";
import { en } from "./en";
import { id } from "./id";

export const exercisesMessages = defineMessages("app.exercises", { en, id });
export const useET = () => useT(exercisesMessages);
export type ET = ReturnType<typeof useET>;
