# Design system

**Idea.** Pal (पल) is Hindi for a moment. The mark is a camera iris whose blades open like a marigold. At full scale the same shape (`Bloom`) sits behind the hero, the wall and the poster.

**Type.** Anek Latin and Anek Devanagari for headings, wide and heavy. Hind for reading. All three come from Indian foundries and are self-hosted.

**Colour.** The eight brand hues are fixed. Roles are in `frontend/src/styles/index.css`: `ground`, `raised`, `ink`, `soft`, `line`, `pop`, `hint`, each with a dark and a light value.

| Hue | Job |
| --- | --- |
| Black #080812 | The ground |
| Purple, magenta, violet | Brand: gradients, the selected tab, charts |
| Blue, cyan | Focus, live state, face search |
| Yellow #FFE341 | The one main action on a screen, and "needs you" |

**Glass.** `glass` for panels, `glass-deep` for menus, dialogs, navigation and anything over a photo. Both turn solid when the browser lacks blur or the person asks for reduced transparency.

**Gradients.** `g-brand`, `g-dusk`, `g-ice`, `g-party`. One per view, never on every card.

**Shape.** Photos 10px, panels 28px, controls fully round.

**Motion.** Slow drift behind content; movement elsewhere answers an action. All of it stops under reduced motion.

**Pictures.** `shared/src/scenes.ts` draws the demo scenes and guests. They are original, so there is nothing to license. Replace them with real event photos when you have permission.

**Words.** Sentence case, plain verbs. A button says what happens, and its confirmation uses the same word.
