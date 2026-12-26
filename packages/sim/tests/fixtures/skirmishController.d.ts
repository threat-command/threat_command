import type { Controller, ControllerFactory, PlayerIndex } from '../../src';
export declare function demoController(player: PlayerIndex): Controller;
/** The demo controller for every computer player; chain it after the real factory so a real one wins where it answers. */
export declare const demoControllers: ControllerFactory;
