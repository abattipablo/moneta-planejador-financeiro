import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createNotifyHandler } from "./handler.ts";

Deno.serve(createNotifyHandler(Deno.env.toObject(), fetch, (task) => EdgeRuntime.waitUntil(task)));
