import { ClaudeBrain, ScriptedBrain, type Brain, type Turn } from "./brain.ts";
import { FallbackBrain, freeProviders, ProviderBrain, writeFreeRuling } from "./free-brain.ts";
import { SEALED, writeRuling, type Ruling } from "./ruling.ts";

export type Services = { name: string; live: boolean; brain: Brain; judgeRuling: (turns: Turn[]) => Promise<Ruling> };

/** Claude if there is a key for it, then the free services, then canned lines. */
export function chooseServices(env: NodeJS.ProcessEnv = process.env): Services {
  if (env.ANTHROPIC_API_KEY) {
    return { name: "Claude", live: true, brain: new ClaudeBrain(), judgeRuling: (turns) => writeRuling(turns) };
  }
  const providers = freeProviders(env);
  if (providers.length) {
    return {
      name: providers.map((p) => `${p.name} (${p.model})`).join(", then "),
      live: true,
      brain: new FallbackBrain(providers.map((p) => new ProviderBrain(p))),
      judgeRuling: (turns) => writeFreeRuling(turns, providers),
    };
  }
  return { name: "canned lines", live: false, brain: new ScriptedBrain(), judgeRuling: async () => SEALED };
}
