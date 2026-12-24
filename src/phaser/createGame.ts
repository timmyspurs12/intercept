import Phaser from 'phaser';
import { GameScene, type GameCallbacks } from './GameScene';

/**
 * Create the Phaser 4 game instance.
 *
 * Responsive layout: Scale.RESIZE makes the logical canvas track the
 * live parent size (the full-viewport #game-root), and GameScene derives
 * every position from `computeLayout()` for the current size — the
 * original 960x640 composition in landscape, a dedicated portrait
 * arrangement (HUD top, large centred grid) in portrait. Text objects
 * opt into device-pixel resolution (see GameScene) for crisp rendering
 * on high-DPR phones. Initial width/height only seed the first frame;
 * RESIZE immediately adopts the parent size.
 */
export function createGame(parentId: string, callbacks: GameCallbacks): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: parentId,
    width: window.innerWidth || 960,
    height: window.innerHeight || 640,
    backgroundColor: '#070b10',
    scale: {
      mode: Phaser.Scale.RESIZE,
    },
    scene: [GameScene],
    callbacks: {
      preBoot: (g) => {
        g.registry.set('interceptCallbacks', callbacks);
      },
    },
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => game.destroy(true));
  }

  return game;
}
