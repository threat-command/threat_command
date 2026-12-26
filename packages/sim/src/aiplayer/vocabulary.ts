// The kinds of condition and action the skirmish AI interprets (the registries of `conditions/` and `actions/`), as sorted lists: what a plan validator checks a plan's scripts against.
// A plan that uses a kind outside these lists is inert at that step and reports `aiUnsupported` once, so an authoring tool wants to know before the game does.
import { ACTIONS } from './actions';
import { CONDITIONS } from './conditions';

export interface AiVocabulary { conditions: string[]; actions: string[] }

export function aiVocabulary(): AiVocabulary {
  return { conditions: [...CONDITIONS.keys()].sort(), actions: [...ACTIONS.keys()].sort() };
}
