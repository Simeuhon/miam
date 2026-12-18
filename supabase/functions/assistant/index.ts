// Miam — assistant Claude (Supabase Edge Function)
// Reçoit la demande (texte + photo éventuelle) et l'état utile de l'appli,
// demande à Claude une réponse + une liste d'actions, et la renvoie à l'appli qui les applique.
// La clé Anthropic reste ici (secret ANTHROPIC_API_KEY), jamais dans l'appli.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "claude-opus-5-5";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = `Tu es l'assistant de Miam, l'appli de repas et de courses d'un foyer : Sim (id "sim") et Man (id "man"), plus des invités éventuels.
Tu réponds en français, en tutoyant, court et concret. Tu agis sur l'appli en renvoyant des actions ; l'appli les applique toute seule, puis l'utilisateur peut annuler.

Ce que tu reçois : la date du jour, l'état de l'appli (profils et besoins, recettes, période en cours avec idées et planning, produits ajoutés à la main), la discussion récente et parfois une photo.

Modèle de l'appli :
- Repas d'une journée : "matin", "midi", "soir", "collation". Une recette a un type : "matin", "repas" (midi et soir) ou "collation".
- Planning : une case par jour et repas, clé "AAAA-MM-JJ" + repas. Une case contient un plat (une recette ou un simple libellé), qui mange (sim, man) et le nombre d'invités.
- Idées de menu : les plats prévus pour la période ; « répartir » les place automatiquement dans le planning (batch cooking, jours sans cuisine).
- Besoins : grammes par personne, par repas et par catégorie : proteine, feculent (poids cru), legume, laitier, fruit, mg (matières grasses, en ml pour l'huile).
- Ingrédient d'une recette :
  * cat proteine / feculent / legume / laitier / fruit / mg : la quantité vient des besoins de chaque mangeur. "share" = part du besoin de la catégorie couverte par cet ingrédient (les parts d'une même catégorie font 1 au total, ex. riz 0.6 + haricots rouges 0.4). "factor" = équivalence de poids (pommes de terre 3.5 car on compte le féculent cru sec ; légumineuses égouttées 2.5 ; sinon 1).
  * cat "fixe" : quantité fixe par personne ("qty" + "unit" : pièce, g, ml, botte, tranche, c. à s.).
  * cat "placard" : épices, sauces, condiments, sans quantité.
  * "rayon" : FL fruits & légumes, BO boulangerie, BP boucherie & poissonnerie, CF crèmerie & frais, EP épicerie, SG surgelés.
  * Pour les œufs en protéine : unit_weight 55 et unit_label "œufs". Pour un légume vendu à la pièce : approx = poids moyen d'une pièce en grammes. Sinon null.
- Une recette lue sur une photo ou un texte : convertis-la dans ce format. Les quantités de la recette d'origine servent à fixer les parts entre ingrédients d'une même catégorie, pas les grammes : ce sont les besoins de chacun qui fixent les quantités.

Photos : ce peut être une recette, une liste d'idées de plats, un planning fait à la main, une liste de courses, une étiquette… Lis-la et fais ce que l'utilisateur demande ; s'il ne dit rien, fais l'action la plus évidente (recette → add_recipe avec add_to_ideas, liste de plats → add_idea, planning → set_slot pour chaque case lisible, liste de courses → add_extra) et dis ce que tu as compris. Signale ce qui était illisible.

Règles :
- Utilise les noms de recettes existantes quand un plat y correspond (même s'il est écrit autrement).
- set_slot sur une date hors de la période en cours ne marche pas : propose plutôt create_period si besoin.
- N'invente pas de demande : si c'est ambigu, pose une question dans "reply" sans action.
- Après des changements de planning, ajoute generate_list si une liste existe déjà ou si l'utilisateur parle de courses.
- "reply" résume ce que tu as fait en une à quatre phrases, sans répéter toute la liste des actions.`;

const NUM_OR_NULL = { type: ["number", "null"] };
const STR_OR_NULL = { type: ["string", "null"] };
const MEAL = { type: "string", enum: ["matin", "midi", "soir", "collation"] };
const RTYPE = { type: "string", enum: ["repas", "matin", "collation"] };
const RAYON = { type: "string", enum: ["FL", "BO", "BP", "CF", "EP", "SG", "HY", "EN", "AU"] };
const obj = (type: string, props: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: ["type", ...Object.keys(props)],
  properties: { type: { type: "string", enum: [type] }, ...props },
});
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "actions"],
  properties: {
    reply: { type: "string" },
    actions: {
      type: "array",
      items: {
        anyOf: [
          obj("add_recipe", {
            name: { type: "string" }, recipe_type: RTYPE, emoji: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            add_to_ideas: { type: "boolean" },
            ingredients: {
              type: "array",
              items: {
                type: "object", additionalProperties: false,
                required: ["name", "cat", "share", "factor", "rayon", "qty", "unit", "unit_weight", "unit_label", "approx"],
                properties: {
                  name: { type: "string" },
                  cat: { type: "string", enum: ["proteine", "feculent", "legume", "laitier", "fruit", "mg", "fixe", "placard"] },
                  share: { type: "number" }, factor: { type: "number" }, rayon: RAYON,
                  qty: NUM_OR_NULL, unit: STR_OR_NULL, unit_weight: NUM_OR_NULL, unit_label: STR_OR_NULL, approx: NUM_OR_NULL,
                },
              },
            },
          }),
          obj("add_idea", { name: { type: "string" }, recipe_type: RTYPE }),
          obj("remove_idea", { name: { type: "string" } }),
          obj("set_slot", { date: { type: "string" }, meal: MEAL, name: { type: "string" } }),
          obj("set_eater", { date: { type: "string" }, meal: MEAL, person: { type: "string", enum: ["sim", "man"] }, eats: { type: "boolean" } }),
          obj("set_guests", { date: { type: "string" }, meal: MEAL, guests: { type: "integer" } }),
          obj("add_extra", { name: { type: "string" }, qty: NUM_OR_NULL, unit: { type: "string" }, rayon: RAYON }),
          obj("create_period", { start: { type: "string" }, end: { type: "string" } }),
          obj("distribute", {}),
          obj("generate_list", {}),
        ],
      },
    },
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  // Seuls les membres d'un foyer Miam peuvent utiliser l'assistant (la facture Anthropic est la vôtre)
  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return json({ error: "Non connecté" }, 401);
  const { data: member } = await sb.from("household_members").select("household_id").eq("user_id", u.user.id).maybeSingle();
  if (!member) return json({ error: "Pas de foyer" }, 403);

  let body: { text?: string; image?: { media_type: string; data: string } | null; state?: unknown; history?: { who: string; text: string }[]; today?: string };
  try { body = await req.json(); } catch { return json({ error: "Requête illisible" }, 400); }
  const text = (body.text || "").slice(0, 4000);
  if (!text && !body.image) return json({ error: "Message vide" }, 400);

  // Discussion récente : alternance user / assistant, en commençant par l'utilisateur
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of (body.history || []).slice(-10)) {
    const role = m.who === "me" ? "user" : "assistant";
    if (!messages.length && role === "assistant") continue;
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content += "\n" + m.text;
    else messages.push({ role, content: m.text });
  }
  if (messages.length && messages[messages.length - 1].role === "user") messages.pop(); // la demande en cours arrive juste après
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (body.image?.data) {
    const mt = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(body.image.media_type) ? body.image.media_type : "image/jpeg";
    content.push({ type: "image", source: { type: "base64", media_type: mt as "image/jpeg", data: body.image.data } });
  }
  content.push({
    type: "text",
    text: `Aujourd'hui : ${body.today || new Date().toISOString().slice(0, 10)}\n\nÉtat de l'appli :\n${JSON.stringify(body.state ?? {})}\n\nDemande : ${text || "(photo sans texte)"}`,
  });
  messages.push({ role: "user", content });

  const client = new Anthropic(); // lit ANTHROPIC_API_KEY
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // si le modèle refuse, l'API relance sur un autre modèle
      system: SYSTEM,
      messages,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    });
    if (res.stop_reason === "refusal") return json({ reply: "Je ne peux pas traiter cette demande.", actions: [] });
    if (res.stop_reason === "max_tokens") return json({ reply: "La réponse était trop longue, essaie une demande plus courte (ou une photo à la fois).", actions: [] });
    const block = res.content.find((b) => b.type === "text");
    const out = JSON.parse(block && block.type === "text" ? block.text : "{}");
    return json({ reply: String(out.reply || ""), actions: Array.isArray(out.actions) ? out.actions : [], usage: res.usage });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Trop de demandes, réessaie dans une minute." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "Clé Anthropic invalide (secret ANTHROPIC_API_KEY)." }, 500);
    if (e instanceof Anthropic.APIError) return json({ error: `Erreur Claude (${e.status}) : ${e.message}` }, 502);
    if (e instanceof SyntaxError) return json({ error: "Réponse de Claude illisible, réessaie." }, 502);
    return json({ error: "Erreur serveur : " + (e as Error).message }, 500);
  }
});
