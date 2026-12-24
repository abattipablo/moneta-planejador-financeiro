import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createBankFeedHandler } from "./handler.ts";

Deno.serve(createBankFeedHandler(Deno.env.toObject()));
