import { defineMessages, useT } from "@openkaldera/app-sdk";
import { en } from "./en";
import { id } from "./id";

export const weatherMessages = defineMessages("app.weather", { en, id });
export const useWT = () => useT(weatherMessages);
