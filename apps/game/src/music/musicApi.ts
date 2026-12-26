// The in-game music player's interface is the audio lane's (packages/client/src/audio/musicPlayer.ts): the 2050 game's real player implements it, and the Zero Hour adapter
// (audio/zhMusicPlayer.ts) implements it over the install's own music programs. Re-exported here so the player UI imports from one place.
export type { MusicChange, MusicContext, MusicPlayerApi, MusicPrefs, MusicTrack } from '@threat-command/client/audio/musicPlayer';
export interface NowPlaying { trackId: string; positionS: number; durationS: number }
