import Phaser from 'phaser';
import { GameScene, type GameCallbacks } from './GameScene';
import { VIEW_HEIGHT, VIEW_WIDTH } from './theme';

/**
 * Create the Phaser 4 game instance. Size is set explicitly (the Phaser 4
 * default is 1024x768) and FIT scaling letterboxes the fixed arena into
 * whatever space the booth display provides.
 */
export function createGame(parentId: string, callbacks: GameCallbacks): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: parentId,
    width: VIEW_WIDTH,
    height: VIEW_HEIGHT,
    backgroundColor: '#0b0e11',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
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
