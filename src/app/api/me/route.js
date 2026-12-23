import { route } from "@/lib/server/api";

export const GET = route(({ db }) => db("api_whoami"));
