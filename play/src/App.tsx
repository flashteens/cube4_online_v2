import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_PLAYERS,
  MIN_PASSWORD_LENGTH,
  MIN_PLAYERS,
  isWildCard,
  type FinalRankingEntry,
  type PublicPlayerInfo,
  type RoomSnapshot,
  type RoomSummary,
  type ServerMessage,
} from '@cube4/shared';
import { audioEngine } from './audio/audioEngine';
import { TableCanvas, type CanvasFxEvent, type InspectedPlayerInfo } from './canvas/TableCanvas';
import { useI18n } from './i18n';
import { OfflineVirtualServer } from './transport/offlineVirtualServer';
import type { IGameTransport } from './transport/types';
import {
  CUSTOM_WS_URL_KEY,
  WebSocketTransport,
  getActiveWsUrl,
  getDefaultWsUrl,
} from './transport/wsTransport';
import { Cube4Logo } from './ui/Cube4Logo';
import { ToastQueue, type ToastItem } from './ui/ToastQueue';
import { WildCardPicker } from './ui/WildCardPicker';
import { resolveWebsiteUrl } from './utils/urlResolver';

type Scene =
  | 'title'
  | 'connecting'
  | 'lobby'
  | 'waiting'
  | 'offline_setup'
  | 'playing'
  | 'summary';

type LobbyTab = 'browse' | 'join' | 'create';

const NICKNAME_STORAGE_KEY = 'cube4.nickname';

function loadSavedNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export const App: React.FC = () => {
  const { locale, toggleLocale, t } = useI18n();

  const [scene, setScene] = useState<Scene>('title');
  const [mode, setMode] = useState<'online' | 'offline'>('online');
  const [myPlayerId, setMyPlayerId] = useState<number | null>(null);
  const [nickname, setNickname] = useState<string>(loadSavedNickname);
  const [nicknameDraft, setNicknameDraft] = useState<string>(loadSavedNickname);

  // Lobby state
  const [lobbyTab, setLobbyTab] = useState<LobbyTab>('browse');
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [joinRoomInput, setJoinRoomInput] = useState('');
  const [createRoomName, setCreateRoomName] = useState('');
  const [createCapacityInput, setCreateCapacityInput] = useState('4');
  const capacitySelectOnMouseUpRef = useRef(false);
  const [createUsePassword, setCreateUsePassword] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [passwordModalRoom, setPasswordModalRoom] = useState<string | null>(null);
  const [passwordPromptVal, setPasswordPromptVal] = useState('');

  // Custom server URL modal
  const [showServerModal, setShowServerModal] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(getActiveWsUrl);

  // Offline setup
  const [offlineCount, setOfflineCount] = useState(4);

  // Room & Match state
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [hand, setHand] = useState<number[]>([]);
  const [waitingFeed, setWaitingFeed] = useState<string[]>([]);
  const [pendingHandIndex, setPendingHandIndex] = useState<number | null>(null);
  const [wildPickerIndex, setWildPickerIndex] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [showOfflineQuitConfirm, setShowOfflineQuitConfirm] = useState(false);
  const [showSurrenderDialog, setShowSurrenderDialog] = useState(false);
  const [showWinnerChoiceModal, setShowWinnerChoiceModal] = useState(false);
  const [isSpectating, setIsSpectating] = useState(false);
  const [rankings, setRankings] = useState<FinalRankingEntry[]>([]);
  const [myFinalOutcome, setMyFinalOutcome] = useState<{
    rank: number;
    outcome: 'won' | 'lost' | 'forfeited';
  } | null>(null);
  const [inspectedInfo, setInspectedInfo] = useState<InspectedPlayerInfo | null>(null);
  const [previousTableCard, setPreviousTableCard] = useState<number | null>(null);
  const [previousTableCardWasWild, setPreviousTableCardWasWild] = useState(false);
  const [yourTurnBannerAtMs, setYourTurnBannerAtMs] = useState<number | null>(null);
  const [someoneWonAtMs, setSomeoneWonAtMs] = useState<number | null>(null);
  const [lastFx, setLastFx] = useState<CanvasFxEvent | null>(null);

  // Countdown state (synced against server clock offset)
  const clockOffsetRef = useRef(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const lastCountdownSecRef = useRef<number | null>(null);

  // Audio mute state mirror
  const [bgmMuted, setBgmMuted] = useState(audioEngine.isBgmMuted());
  const [sfxMuted, setSfxMuted] = useState(audioEngine.isSfxMuted());

  // Toast queue
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(1);
  const fxSeqRef = useRef(1);
  const reqSeqRef = useRef(1);

  const transportRef = useRef<IGameTransport | null>(null);
  const pendingPlayRef = useRef<{ requestId: string; handIndex: number } | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  roomRef.current = room;
  const myIdRef = useRef<number | null>(null);
  myIdRef.current = myPlayerId;
  const sceneRef = useRef<Scene>(scene);
  sceneRef.current = scene;

  const pushToast = useCallback((text: string, kind: 'info' | 'broadcast' = 'info') => {
    const id = toastSeqRef.current++;
    setToasts((prev) => [...prev, { id, text, kind }]);
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    return audioEngine.subscribe(() => {
      setBgmMuted(audioEngine.isBgmMuted());
      setSfxMuted(audioEngine.isSfxMuted());
    });
  }, []);

  // Unlock Web Audio on first user interaction anywhere
  useEffect(() => {
    const onFirstGesture = () => audioEngine.unlock();
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // Keep dual-layer BGM synchronized with scene
  useEffect(() => {
    if (scene === 'title' || scene === 'connecting') {
      audioEngine.setBgmStage('title');
    } else if (scene === 'lobby' || scene === 'waiting' || scene === 'offline_setup') {
      audioEngine.setBgmStage('lobby');
    } else if (scene === 'playing') {
      audioEngine.setBgmStage(isPaused ? 'paused' : 'playing');
    } else if (scene === 'summary') {
      audioEngine.setBgmStage('lobby');
    }
  }, [scene, isPaused]);

  // Helper to resolve readable player label (unified 🤖 Bot N for both online & offline)
  const formatPlayerLabel = useCallback(
    (player: { id: number; nickname: string | null; isBot?: boolean; botIndex?: number }): string => {
      if (player.isBot) {
        return `🤖 ${t('offline.botName', { num: player.botIndex ?? player.id })}`;
      }
      if (player.nickname) return player.nickname;
      return `#${player.id}`;
    },
    [t],
  );

  const displayPlayerName = useCallback(
    (playerId: number, snap: RoomSnapshot | null): string => {
      const found = snap?.players.find((pl) => pl.id === playerId);
      if (found) {
        if (found.isBot || found.nickname) {
          return `${formatPlayerLabel(found)} (#${playerId})`;
        }
      }
      return `#${playerId}`;
    },
    [formatPlayerLabel],
  );

  const normalizeCapacity = useCallback((raw: string): number => {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isNaN(parsed)) return MIN_PLAYERS;
    return Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, parsed));
  }, []);

  // Countdown tick effect (only when it is MY turn during active match)
  const isMyTurn =
    scene === 'playing' &&
    room !== null &&
    myPlayerId !== null &&
    room.currentTurnPlayerId === myPlayerId &&
    myFinalOutcome === null;

  useEffect(() => {
    if (!isMyTurn || isPaused || !room?.turnDeadlineMs) {
      setRemainingSeconds(null);
      lastCountdownSecRef.current = null;
      return;
    }

    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const msLeft = (room.turnDeadlineMs ?? 0) - serverNow;
      const sec = Math.ceil(msLeft / 1000);
      if (sec <= 10 && sec >= 1) {
        setRemainingSeconds(sec);
        if (lastCountdownSecRef.current !== sec) {
          lastCountdownSecRef.current = sec;
          audioEngine.playSfx('DT', 0.7);
          if (sec === 5 || sec === 4) audioEngine.playSfx('DF', 0.8);
          else if (sec === 3) audioEngine.playSfx('D3', 0.9);
          else if (sec === 2) audioEngine.playSfx('D2', 0.95);
          else if (sec === 1) audioEngine.playSfx('D1', 1.0);
        }
      } else {
        setRemainingSeconds(null);
        lastCountdownSecRef.current = null;
      }
    };

    tick();
    const timer = setInterval(tick, 120);
    return () => clearInterval(timer);
  }, [isMyTurn, isPaused, room?.turnDeadlineMs]);

  // Esc key closes dialogs or toggles offline pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showServerModal) {
        setShowServerModal(false);
        return;
      }
      if (passwordModalRoom) {
        setPasswordModalRoom(null);
        return;
      }
      if (wildPickerIndex !== null) {
        setWildPickerIndex(null);
        return;
      }
      if (showOfflineQuitConfirm) {
        setShowOfflineQuitConfirm(false);
        return;
      }
      if (showSurrenderDialog) {
        setShowSurrenderDialog(false);
        return;
      }
      if (scene === 'playing' && mode === 'offline' && !showWinnerChoiceModal) {
        const nextPaused = !isPaused;
        setIsPaused(nextPaused);
        transportRef.current?.setPaused?.(nextPaused);
        if (nextPaused) audioEngine.playSfx('KP');
        else audioEngine.playSfx('KB');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showServerModal,
    passwordModalRoom,
    wildPickerIndex,
    showOfflineQuitConfirm,
    showSurrenderDialog,
    showWinnerChoiceModal,
    scene,
    mode,
    isPaused,
  ]);

  // Handle all inbound ServerMessages (shared identically between Online & Offline!)
  const handleServerMessage = useCallback(
    (msg: ServerMessage) => {
      const currentRoom = roomRef.current;
      const myId = myIdRef.current;

      switch (msg.type) {
        case 'welcome': {
          clockOffsetRef.current = msg.payload.serverTimeMs - Date.now();
          setMyPlayerId(msg.payload.playerId);
          if (transportRef.current?.mode === 'online') {
            setScene('lobby');
            // Auto-apply saved nickname & load public rooms
            const saved = loadSavedNickname().trim();
            if (saved) {
              transportRef.current.send({
                type: 'set_nickname',
                payload: { nickname: saved },
              });
            }
            transportRef.current.send({ type: 'list_rooms', payload: {} });
          }
          if (msg.payload.broadcasts.length > 0) {
            audioEngine.playSfx('RI');
            for (const item of msg.payload.broadcasts) {
              pushToast(t('toast.systemBroadcast', { message: item.message }), 'broadcast');
            }
          }
          break;
        }

        case 'system_broadcast': {
          audioEngine.playSfx('RI');
          pushToast(t('toast.systemBroadcast', { message: msg.payload.item.message }), 'broadcast');
          break;
        }

        case 'nickname_updated': {
          const nick = msg.payload.nickname ?? '';
          setNickname(nick);
          setNicknameDraft(nick);
          try {
            localStorage.setItem(NICKNAME_STORAGE_KEY, nick);
          } catch {
            // ignore
          }
          if (sceneRef.current === 'lobby') {
            pushToast(
              nick ? t('lobby.nicknameUpdated', { name: nick }) : t('lobby.nicknameCleared'),
            );
          }
          break;
        }

        case 'player_nickname_changed': {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  players: prev.players.map((pl) =>
                    pl.id === msg.payload.playerId ? { ...pl, nickname: msg.payload.nickname } : pl,
                  ),
                }
              : prev,
          );
          break;
        }

        case 'room_list': {
          setPublicRooms(msg.payload.rooms);
          break;
        }

        case 'room_joined': {
          clearToasts();
          setPasswordModalRoom(null);
          setPasswordPromptVal('');
          setRoom(msg.payload.room);
          setMyFinalOutcome(null);
          setRankings([]);
          if (msg.payload.room.phase === 'waiting') {
            setScene('waiting');
            if (msg.payload.isCreator) {
              audioEngine.playSfx('EM');
              setWaitingFeed([t('waiting.roomCreated', { roomName: msg.payload.room.roomName })]);
            } else {
              audioEngine.playSfx('EJ');
              setWaitingFeed([]);
              if (msg.payload.room.botVote?.active) {
                setTimeout(() => {
                  if (sceneRef.current === 'waiting') {
                    audioEngine.playSfx('KG');
                  }
                }, 180);
              }
            }
          }
          break;
        }

        case 'room_player_joined': {
          audioEngine.playSfx('EA');
          setRoom((prev) => {
            if (!prev) return prev;
            const exists = prev.players.some((pl) => pl.id === msg.payload.player.id);
            return {
              ...prev,
              botVote: msg.payload.botVote ?? prev.botVote,
              players: exists ? prev.players : [...prev.players, msg.payload.player],
            };
          });
          const joinLabel = msg.payload.player.nickname
            ? `${msg.payload.player.nickname} (#${msg.payload.player.id})`
            : `#${msg.payload.player.id}`;
          setWaitingFeed((prev) => [t('waiting.playerJoined', { name: joinLabel }), ...prev].slice(0, 6));
          break;
        }

        case 'room_player_left': {
          audioEngine.playSfx('EL');
          const leaverName = displayPlayerName(msg.payload.playerId, currentRoom);
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  botVote: msg.payload.botVote ?? prev.botVote,
                  players: prev.players.filter((pl) => pl.id !== msg.payload.playerId),
                }
              : prev,
          );
          setWaitingFeed((prev) => [t('waiting.playerLeft', { name: leaverName }), ...prev].slice(0, 6));
          break;
        }

        case 'bot_vote_updated': {
          if (msg.payload.newlyOpened) {
            audioEngine.playSfx('KG');
          }
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  botVote: {
                    active: msg.payload.active,
                    agreedPlayerIds: msg.payload.agreedPlayerIds,
                  },
                }
              : prev,
          );
          break;
        }

        case 'left_room': {
          setRoom(null);
          setHand([]);
          setPendingHandIndex(null);
          setWildPickerIndex(null);
          setIsPaused(false);
          setShowOfflineQuitConfirm(false);
          setShowSurrenderDialog(false);
          setShowWinnerChoiceModal(false);
          setIsSpectating(false);
          setMyFinalOutcome(null);
          setRankings([]);
          setInspectedInfo(null);
          setPreviousTableCard(null);
          setPreviousTableCardWasWild(false);
          setYourTurnBannerAtMs(null);
          setSomeoneWonAtMs(null);
          if (transportRef.current?.mode === 'online') {
            setScene('lobby');
            transportRef.current.send({ type: 'list_rooms', payload: {} });
          } else {
            setScene('offline_setup');
          }
          break;
        }

        case 'game_started': {
          clearToasts();
          clockOffsetRef.current = msg.payload.serverTimeMs - Date.now();
          setRoom(msg.payload.room);
          setHand(msg.payload.yourHand);
          setPendingHandIndex(null);
          pendingPlayRef.current = null;
          setWildPickerIndex(null);
          setIsPaused(false);
          setShowOfflineQuitConfirm(false);
          setShowSurrenderDialog(false);
          setShowWinnerChoiceModal(false);
          setIsSpectating(false);
          setMyFinalOutcome(null);
          setRankings([]);
          setInspectedInfo(null);
          setPreviousTableCard(null);
          setPreviousTableCardWasWild(false);
          setSomeoneWonAtMs(null);
          setLastFx(null);
          setScene('playing');

          if (msg.payload.room.currentTurnPlayerId === myId) {
            setYourTurnBannerAtMs(performance.now());
            audioEngine.playSfx('SY');
            audioEngine.playSfx('TY');
          } else {
            setYourTurnBannerAtMs(null);
            audioEngine.playSfx('SP');
          }
          break;
        }

        case 'state_sync': {
          clockOffsetRef.current = msg.payload.serverTimeMs - Date.now();
          setRoom(msg.payload.room);
          setHand(msg.payload.yourHand);
          setPendingHandIndex(null);
          pendingPlayRef.current = null;
          break;
        }

        case 'card_played': {
          const p = msg.payload;
          const isMe = p.actorId === myId;
          const wasMyTurnBefore = currentRoom?.currentTurnPlayerId === myId;
          const isMyTurnNow = p.nextTurnPlayerId === myId;

          // Update my hand accurately if I played
          if (isMe) {
            audioEngine.stopTurnGong();
            const pendingIdx =
              pendingPlayRef.current && pendingPlayRef.current.requestId === msg.requestId
                ? pendingPlayRef.current.handIndex
                : null;
            pendingPlayRef.current = null;
            setPendingHandIndex(null);

            setHand((prev) => {
              const next = [...prev];
              if (pendingIdx !== null && pendingIdx >= 0 && pendingIdx < next.length) {
                next.splice(pendingIdx, 1);
              } else {
                const idx = next.findIndex((c) =>
                  p.wasWild ? isWildCard(c) : c === p.playedCardCode,
                );
                if (idx !== -1) next.splice(idx, 1);
              }
              if (p.drawnCardCode !== undefined) {
                next.push(p.drawnCardCode);
              }
              return next;
            });
          }

          // Preserve previous table card for non-duplicating card flight animation!
          setPreviousTableCard(currentRoom?.tableCard ?? null);
          setPreviousTableCardWasWild(currentRoom?.tableCardWasWild ?? false);

          // Update room snapshot
          setRoom((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              tableCard: p.playedCardCode,
              tableCardWasWild: p.wasWild,
              currentTurnPlayerId: p.nextTurnPlayerId,
              turnDeadlineMs: p.turnDeadlineMs,
              players: prev.players.map((pl) => {
                if (pl.id !== p.actorId) return pl;
                if (p.winnerRank !== undefined) {
                  return { ...pl, cardCount: 0, status: 'won', rank: p.winnerRank };
                }
                return { ...pl, cardCount: p.actorCardCount };
              }),
            };
          });

          // Trigger Canvas FX
          const calloutLabel =
            p.action === 'cut'
              ? t('game.cutCallout')
              : p.action === 'half_match'
                ? t('game.halfMatchCallout')
                : t('game.matchCallout');
          setLastFx({
            id: fxSeqRef.current++,
            kind: p.action,
            actorId: p.actorId,
            playedCardCode: p.playedCardCode,
            wasWild: p.wasWild,
            label: calloutLabel,
            timestampMs: performance.now(),
          });

          // Audio routing matching full 38-SFX spec
          if (isMe) {
            if (p.winnerRank !== undefined) {
              audioEngine.playSfx('YN');
              setMyFinalOutcome({ rank: p.winnerRank, outcome: 'won' });
              // If 2+ active players still remain, prompt whether to spectate or leave early!
              if (p.nextTurnPlayerId !== null) {
                setShowWinnerChoiceModal(true);
              }
            } else if (p.action === 'cut') {
              audioEngine.playSfx('YC');
            } else if (p.action === 'half_match') {
              audioEngine.playSfx('YS');
            } else {
              audioEngine.playSfx('YK');
            }
          } else {
            if (p.winnerRank !== undefined) {
              const actorName = displayPlayerName(p.actorId, currentRoom);
              pushToast(t('toast.playerWon', { name: actorName, rank: p.winnerRank }));
              if (p.nextTurnPlayerId !== null) {
                setSomeoneWonAtMs(performance.now());
                audioEngine.playSfx('PN');
              }
            }

            if (p.action === 'cut') {
              if (wasMyTurnBefore && !isMyTurnNow) {
                audioEngine.stopTurnGong();
                audioEngine.playSfx('PC');
                const actorName = displayPlayerName(p.actorId, currentRoom);
                pushToast(t('toast.youWereCut', { name: actorName }));
              } else {
                audioEngine.playSfx('TC');
              }
            } else if (p.action === 'half_match') {
              audioEngine.playSfx('PS');
            } else {
              audioEngine.playSfx('PK');
            }
          }

          if (
            isMyTurnNow &&
            ((!wasMyTurnBefore || p.action === 'cut') || p.actorId !== myId) &&
            !(isMe && p.winnerRank !== undefined)
          ) {
            setYourTurnBannerAtMs(performance.now());
            audioEngine.playSfx('TY');
          }
          break;
        }

        case 'turn_passed': {
          const p = msg.payload;
          const isMe = p.actorId === myId;
          const isMyTurnNow = p.nextTurnPlayerId === myId;

          if (isMe) {
            audioEngine.stopTurnGong();
          }

          setPreviousTableCard(currentRoom?.tableCard ?? null);
          setPreviousTableCardWasWild(currentRoom?.tableCardWasWild ?? false);

          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  tableCard: p.generatedCardCode,
                  tableCardWasWild: false,
                  currentTurnPlayerId: p.nextTurnPlayerId,
                  turnDeadlineMs: p.turnDeadlineMs,
                }
              : prev,
          );

          setLastFx({
            id: fxSeqRef.current++,
            kind: p.reason === 'timeout' ? 'timeout' : 'pass',
            actorId: p.actorId,
            playedCardCode: p.generatedCardCode,
            wasWild: false,
            label: p.reason === 'timeout' ? t('game.timesUp') : t('game.passCallout'),
            timestampMs: performance.now(),
          });

          if (p.reason === 'timeout') {
            audioEngine.playSfx('D0');
            const actorName = displayPlayerName(p.actorId, currentRoom);
            pushToast(t('toast.timeoutPass', { name: actorName }));
          } else if (isMe) {
            audioEngine.playSfx('YP');
          } else {
            audioEngine.playSfx('PP');
          }

          if (isMyTurnNow) {
            setYourTurnBannerAtMs(performance.now());
            audioEngine.playSfx('TY');
          }
          break;
        }

        case 'player_eliminated': {
          const p = msg.payload;
          const isMe = p.playerId === myId;
          const wasMyTurn = currentRoom?.currentTurnPlayerId === myId;
          const isMyTurnNow = p.nextTurnPlayerId === myId;

          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  currentTurnPlayerId: p.nextTurnPlayerId,
                  turnDeadlineMs: p.turnDeadlineMs,
                  players: prev.players.map((pl) =>
                    pl.id === p.playerId
                      ? { ...pl, cardCount: 0, status: 'forfeited', rank: p.rank }
                      : pl,
                  ),
                }
              : prev,
          );

          if (isMe) {
            audioEngine.stopTurnGong();
            setMyFinalOutcome({ rank: p.rank, outcome: 'forfeited' });
            setScene('summary');
          } else {
            const name = displayPlayerName(p.playerId, currentRoom);
            pushToast(
              p.reason === 'disconnect'
                ? t('toast.playerDisconnected', { name, rank: p.rank })
                : t('toast.playerForfeited', { name, rank: p.rank }),
            );
            if (p.nextTurnPlayerId !== null) {
              audioEngine.playSfx('PL');
            }
            if (!wasMyTurn && isMyTurnNow) {
              setYourTurnBannerAtMs(performance.now());
              audioEngine.playSfx('TY');
            }
          }
          break;
        }

        case 'game_over': {
          audioEngine.stopTurnGong();
          setWildPickerIndex(null);
          setShowSurrenderDialog(false);
          setShowOfflineQuitConfirm(false);
          setShowWinnerChoiceModal(false);
          setIsSpectating(false);
          setIsPaused(false);
          setRankings(msg.payload.rankings);

          const mine = msg.payload.rankings.find((r) => r.playerId === myId);
          if (mine) {
            setMyFinalOutcome({ rank: mine.rank, outcome: mine.outcome });
            if (mine.outcome === 'lost') {
              audioEngine.playSfx('YL');
            } else if (
              mine.outcome === 'won' &&
              msg.payload.lastStandingWinnerId === myId
            ) {
              audioEngine.playSfx('YN');
            }
          }
          setScene('summary');
          break;
        }

        case 'error': {
          const e = msg.payload;
          // Unlock optimistic hand slot if play_card failed
          if (pendingPlayRef.current && pendingPlayRef.current.requestId === msg.requestId) {
            pendingPlayRef.current = null;
            setPendingHandIndex(null);
          }

          if (e.code === 'ROOM_PASSWORD_REQUIRED' && typeof e.params?.roomName === 'string') {
            audioEngine.playSfx('KB');
            setPasswordModalRoom(e.params.roomName);
            setPasswordPromptVal('');
            return;
          }

          if (e.code === 'ROOM_PASSWORD_INVALID') {
            audioEngine.playSfx('BF');
          } else {
            audioEngine.playSfx('YI');
          }

          pushToast(t(e.messageKey, e.params));
          break;
        }
      }
    },
    [clearToasts, displayPlayerName, pushToast, t],
  );

  // Cleanup transport on unmount
  useEffect(() => {
    return () => {
      transportRef.current?.disconnect();
    };
  }, []);

  // --- Mode Launchers ---

  const startOnlineMode = () => {
    audioEngine.unlock();
    audioEngine.playSfx('KB');
    transportRef.current?.disconnect();

    setMode('online');
    setScene('connecting');
    const wsTransport = new WebSocketTransport(getActiveWsUrl());
    transportRef.current = wsTransport;

    wsTransport.subscribe(handleServerMessage);
    wsTransport.onStatusChange((status, reason) => {
      if (status === 'disconnected' && reason !== 'user_closed') {
        audioEngine.stopTurnGong();
        setScene('title');
        setRoom(null);
        setHand([]);
        setMyPlayerId(null);
        pushToast(
          reason === 'connect_failed' ? t('toast.connectFailed') : t('toast.disconnected'),
        );
      }
    });
    wsTransport.connect();
  };

  const openOfflineSetup = () => {
    audioEngine.unlock();
    audioEngine.playSfx('KB');
    transportRef.current?.disconnect();
    transportRef.current = null;
    setMode('offline');
    setMyPlayerId(0);
    setScene('offline_setup');
  };

  const launchOfflineMatch = () => {
    audioEngine.unlock();
    audioEngine.playSfx('KB');
    const cleanNick = nicknameDraft.trim();
    setNickname(cleanNick);
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, cleanNick);
    } catch {
      // ignore
    }

    transportRef.current?.disconnect();
    const virtual = new OfflineVirtualServer(
      offlineCount,
      cleanNick || null,
      t('offline.roomName'),
    );
    transportRef.current = virtual;
    virtual.subscribe(handleServerMessage);
    virtual.start();
  };

  const disconnectToTitle = () => {
    audioEngine.playSfx('KB');
    audioEngine.stopTurnGong();
    transportRef.current?.disconnect();
    transportRef.current = null;
    setRoom(null);
    setHand([]);
    setMyPlayerId(null);
    setMyFinalOutcome(null);
    setRankings([]);
    setIsPaused(false);
    setScene('title');
  };

  // --- Lobby & Gameplay Actions ---

  const submitNickname = (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.playSfx('KB');
    transportRef.current?.send({
      type: 'set_nickname',
      payload: { nickname: nicknameDraft.trim() },
    });
  };

  const refreshRooms = (searchOverride?: string) => {
    audioEngine.playSfx('KB');
    const q = searchOverride ?? roomSearch;
    transportRef.current?.send({
      type: 'list_rooms',
      payload: q.trim() ? { search: q.trim() } : {},
    });
  };

  const submitCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.playSfx('KB');
    const name = createRoomName.trim();
    if (!name) {
      audioEngine.playSfx('YI');
      pushToast(t('errors.invalidRoomName'));
      return;
    }
    if (
      createUsePassword &&
      (createPassword.length < MIN_PASSWORD_LENGTH || createPassword.length > 32)
    ) {
      audioEngine.playSfx('YI');
      pushToast(t('lobby.passwordTooShort'));
      return;
    }
    const normalizedCapacity = normalizeCapacity(createCapacityInput);
    setCreateCapacityInput(String(normalizedCapacity));
    transportRef.current?.send({
      type: 'create_room',
      payload: {
        roomName: name,
        capacity: normalizedCapacity,
        ...(createUsePassword ? { password: createPassword } : {}),
      },
    });
  };

  const requestJoinRoom = (name: string, password?: string) => {
    audioEngine.playSfx('KB');
    const trimmed = name.trim();
    if (!trimmed) {
      audioEngine.playSfx('YI');
      pushToast(t('errors.invalidRoomName'));
      return;
    }
    transportRef.current?.send({
      type: 'join_room',
      payload: {
        roomName: trimmed,
        ...(password ? { password } : {}),
      },
    });
  };

  const handleCardClick = useCallback(
    (handIndex: number, cardCode: number) => {
      if (pendingPlayRef.current !== null || isPaused || myFinalOutcome !== null) return;
      if (isWildCard(cardCode)) {
        audioEngine.playSfx('WA');
        setWildPickerIndex(handIndex);
        return;
      }

      audioEngine.playSfx('KG');
      const requestId = `play-${reqSeqRef.current++}`;
      pendingPlayRef.current = { requestId, handIndex };
      setPendingHandIndex(handIndex);
      transportRef.current?.send({
        type: 'play_card',
        requestId,
        payload: { handCardCode: cardCode },
      });
    },
    [isPaused, myFinalOutcome],
  );

  const handleConfirmWild = (declaredCardCode: number) => {
    if (wildPickerIndex === null) return;
    const handIndex = wildPickerIndex;
    setWildPickerIndex(null);
    const requestId = `play-${reqSeqRef.current++}`;
    pendingPlayRef.current = { requestId, handIndex };
    setPendingHandIndex(handIndex);
    transportRef.current?.send({
      type: 'play_card',
      requestId,
      payload: { handCardCode: 64, declaredCardCode },
    });
  };

  const handlePassClick = () => {
    if (isPaused || myFinalOutcome !== null) return;
    audioEngine.playSfx('KB');
    transportRef.current?.send({ type: 'pass_turn', payload: {} });
  };

  const handleTrayCloseClick = () => {
    if (isSpectating) {
      audioEngine.playSfx('KB');
      transportRef.current?.send({ type: 'leave_room', payload: {} });
      return;
    }
    if (mode === 'offline') {
      const next = !isPaused;
      setIsPaused(next);
      setShowOfflineQuitConfirm(false);
      transportRef.current?.setPaused?.(next);
      audioEngine.playSfx(next ? 'KP' : 'KB');
    } else {
      audioEngine.playSfx('KB');
      setShowSurrenderDialog(true);
    }
  };

  const saveServerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const val = serverUrlDraft.trim();
    if (!val.startsWith('ws://') && !val.startsWith('wss://')) {
      audioEngine.playSfx('YI');
      pushToast(t('serverModal.invalidUrl'));
      return;
    }
    try {
      localStorage.setItem(CUSTOM_WS_URL_KEY, val);
    } catch {
      // ignore
    }
    audioEngine.playSfx('KB');
    setShowServerModal(false);
    pushToast(t('serverModal.saved'));
  };

  const resetServerUrl = () => {
    try {
      localStorage.removeItem(CUSTOM_WS_URL_KEY);
    } catch {
      // ignore
    }
    setServerUrlDraft(getDefaultWsUrl());
    audioEngine.playSfx('KB');
  };

  const myDisplayHeader = useMemo(() => {
    if (nickname.trim()) return t('hud.greeting', { name: nickname.trim() });
    return `${t('app.byline')} ${t('app.version')}`;
  }, [nickname, t]);

  const turnStatusBanner = useMemo(() => {
    if (scene !== 'playing' || !room || room.currentTurnPlayerId === null) return null;
    if (room.currentTurnPlayerId === myPlayerId) {
      return { text: t('hud.yourTurn'), isMine: true };
    }
    return {
      text: t('hud.playerTurn', { name: displayPlayerName(room.currentTurnPlayerId, room) }),
      isMine: false,
    };
  }, [scene, room, myPlayerId, t, displayPlayerName]);

  const websiteUrl = resolveWebsiteUrl(
    {
      websiteUrl: import.meta.env.VITE_WEBSITE_URL as string | undefined,
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL as string | undefined,
      wsPath: import.meta.env.VITE_WS_PATH as string | undefined,
    },
    typeof window !== 'undefined' ? window.location.pathname : undefined,
  );

  return (
    <div className="flex h-full w-full flex-col bg-[#02052E] text-white select-none">
      {/* Top Status Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-indigo-500/30 bg-[#04093B]/90 px-3 sm:px-5 py-2 text-xs sm:text-base">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-cyan-300">{t('hud.id')}:</span>
          <span className="font-black text-amber-300 truncate">
            {myPlayerId !== null ? myPlayerId : '—'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-cyan-300">{t('hud.room')}:</span>
          <span className="font-black text-amber-300 truncate max-w-[160px] sm:max-w-[260px]">
            {room ? room.roomName : '—'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-black text-amber-300">
            {room ? t('hud.playersCount', { count: room.capacity }) : t('hud.unknownPlayers')}
          </span>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 overflow-hidden">
        {/* === TITLE SCREEN === */}
        {scene === 'title' && (
          <div className="flex h-full flex-col items-center justify-center p-4 overflow-y-auto">
            <a
              href={websiteUrl}
              target="_blank"
              rel="noreferrer"
              title={t('title.rulesSite')}
              className="transition-transform hover:scale-105"
            >
              <Cube4Logo />
            </a>

            <div className="mt-5 w-full max-w-xl rounded-3xl border-2 border-slate-200/70 bg-gradient-to-b from-slate-300/25 via-slate-500/20 to-slate-800/40 p-6 sm:p-8 shadow-2xl backdrop-blur-md">
              <h1 className="text-center text-xl sm:text-2xl font-extrabold text-amber-300 drop-shadow">
                {t('title.subtitle')}
              </h1>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={startOnlineMode}
                  className="rounded-full border-2 border-purple-300 bg-gradient-to-r from-violet-600 via-purple-500 to-indigo-600 px-6 py-3.5 text-lg font-black text-white shadow-lg shadow-purple-900/50 transition hover:brightness-110 active:scale-95 cursor-pointer"
                >
                  {t('title.onlineMode')}
                </button>
                <button
                  type="button"
                  onClick={openOfflineSetup}
                  className="rounded-full border-2 border-cyan-200 bg-gradient-to-r from-sky-500 via-cyan-500 to-teal-500 px-6 py-3.5 text-lg font-black text-slate-950 shadow-lg shadow-cyan-900/40 transition hover:brightness-110 active:scale-95 cursor-pointer"
                >
                  {t('title.offlineMode')}
                </button>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('KB');
                    setServerUrlDraft(getActiveWsUrl());
                    setShowServerModal(true);
                  }}
                  className="rounded-full border border-slate-400/50 bg-slate-900/60 px-4 py-1.5 font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  ⚙ {t('title.serverSettings')}
                </button>
                <a
                  href={websiteUrl}
                  className="rounded-full border border-indigo-400/50 bg-indigo-950/70 px-4 py-1.5 font-semibold text-cyan-200 hover:bg-indigo-900"
                >
                  📖 {t('app.websiteLink')}
                </a>
              </div>
            </div>
          </div>
        )}

        {/* === CONNECTING === */}
        {scene === 'connecting' && (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
            <Cube4Logo />
            <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/40 bg-slate-900/80 px-6 py-4">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-cyan-300 border-t-transparent" />
              <span className="text-lg font-bold text-cyan-200">{t('app.loading')}</span>
            </div>
            <button
              type="button"
              onClick={disconnectToTitle}
              className="rounded-full bg-slate-700 hover:bg-slate-600 px-5 py-2 text-sm font-semibold cursor-pointer"
            >
              {t('app.cancel')}
            </button>
          </div>
        )}

        {/* === ONLINE LOBBY === */}
        {scene === 'lobby' && (
          <div className="flex h-full flex-col items-center justify-start sm:justify-center p-3 sm:p-5 overflow-y-auto">
            <div className="w-full max-w-2xl rounded-3xl border-2 border-sky-300/60 bg-gradient-to-b from-sky-900/70 to-indigo-950/90 p-4 sm:p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h1 className="text-xl sm:text-2xl font-black text-amber-300">{t('lobby.title')}</h1>
                <button
                  type="button"
                  onClick={disconnectToTitle}
                  className="rounded-full bg-rose-600/90 hover:bg-rose-500 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-white cursor-pointer"
                >
                  {t('lobby.disconnect')}
                </button>
              </div>

              {/* Nickname Bar */}
              <form
                onSubmit={submitNickname}
                className="mb-4 flex flex-col sm:flex-row gap-2 rounded-2xl bg-slate-950/50 p-3 border border-sky-400/25"
              >
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-cyan-200 mb-1">
                    {t('lobby.nicknameLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder={t('lobby.nicknamePlaceholder')}
                    className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="sm:self-end rounded-xl bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  {t('lobby.setNickname')}
                </button>
              </form>

              {/* Lobby Tabs */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                {(
                  [
                    ['browse', t('lobby.tabBrowse')],
                    ['join', t('lobby.tabJoin')],
                    ['create', t('lobby.tabCreate')],
                  ] as const
                ).map(([tabKey, label]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => {
                      audioEngine.playSfx('KB');
                      setLobbyTab(tabKey);
                      if (tabKey === 'browse') refreshRooms();
                    }}
                    className={`rounded-xl py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
                      lobbyTab === tabKey
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'bg-slate-900/60 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Tab 1: Browse Open Public Rooms */}
              {lobbyTab === 'browse' && (
                <div>
                  <div className="flex gap-2 mb-3">
                    <input
                      type="text"
                      value={roomSearch}
                      onChange={(e) => setRoomSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') refreshRooms();
                      }}
                      placeholder={t('lobby.searchPlaceholder')}
                      className="flex-1 rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => refreshRooms()}
                      className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 cursor-pointer"
                    >
                      ↻ {t('lobby.refresh')}
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {publicRooms.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-600 py-8 text-center text-sm text-slate-300">
                        {t('lobby.noOpenRooms')}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {publicRooms.map((rm) => (
                          <button
                            key={rm.roomName}
                            type="button"
                            onClick={() => requestJoinRoom(rm.roomName)}
                            className="flex flex-col items-start rounded-2xl border border-lime-400/40 bg-emerald-950/80 hover:bg-emerald-900/90 px-4 py-3 text-left transition cursor-pointer"
                          >
                            <span className="font-extrabold text-amber-300 truncate w-full">
                              {rm.roomName}
                            </span>
                            <span className="text-xs text-emerald-200 mt-0.5">
                              {t('lobby.roomSlots', {
                                capacity: rm.capacity,
                                missing: rm.capacity - rm.playerCount,
                              })}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Join Room by Exact Name */}
              {lobbyTab === 'join' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    requestJoinRoom(joinRoomInput);
                  }}
                  className="space-y-3"
                >
                  <p className="text-xs sm:text-sm text-sky-200">{t('lobby.joinByNameHint')}</p>
                  <div>
                    <label className="block text-xs font-semibold text-cyan-200 mb-1">
                      {t('lobby.roomNameLabel')}
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      value={joinRoomInput}
                      onChange={(e) => setJoinRoomInput(e.target.value)}
                      placeholder={t('lobby.roomNamePlaceholder')}
                      className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-gradient-to-r from-sky-400 to-blue-600 py-3 text-sm font-black text-white shadow-lg hover:brightness-110 cursor-pointer"
                  >
                    {t('lobby.joinRoomBtn')}
                  </button>
                </form>
              )}

              {/* Tab 3: Atomic Create Room */}
              {lobbyTab === 'create' && (
                <form onSubmit={submitCreateRoom} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-cyan-200 mb-1">
                        {t('lobby.roomNameLabel')}
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={createRoomName}
                        onChange={(e) => setCreateRoomName(e.target.value)}
                        placeholder={t('lobby.roomNamePlaceholder')}
                        className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-cyan-200 mb-1">
                        {t('lobby.capacityLabel')}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={3}
                        value={createCapacityInput}
                        onFocus={(e) => {
                          capacitySelectOnMouseUpRef.current = true;
                          const el = e.currentTarget;
                          el.select();
                          requestAnimationFrame(() => el.select());
                        }}
                        onMouseUp={(e) => {
                          if (capacitySelectOnMouseUpRef.current) {
                            e.preventDefault();
                            e.currentTarget.select();
                            capacitySelectOnMouseUpRef.current = false;
                          }
                        }}
                        onChange={(e) => {
                          setCreateCapacityInput(e.target.value.replace(/[^\d]/g, ''));
                        }}
                        onBlur={() => {
                          capacitySelectOnMouseUpRef.current = false;
                          setCreateCapacityInput(String(normalizeCapacity(createCapacityInput)));
                        }}
                        className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-bold text-amber-300 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createUsePassword}
                      onChange={(e) => setCreateUsePassword(e.target.checked)}
                      className="h-4 w-4 rounded accent-purple-500"
                    />
                    <span>{t('lobby.enablePassword')}</span>
                  </label>

                  {createUsePassword && (
                    <div>
                      <label className="block text-xs font-semibold text-cyan-200 mb-1">
                        {t('lobby.passwordLabel')}
                      </label>
                      <input
                        type="password"
                        minLength={6}
                        maxLength={32}
                        value={createPassword}
                        onChange={(e) => setCreatePassword(e.target.value)}
                        placeholder={t('lobby.passwordPlaceholder')}
                        className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-gradient-to-r from-purple-500 to-indigo-600 py-3 text-sm font-black text-white shadow-lg hover:brightness-110 cursor-pointer"
                  >
                    {t('lobby.createRoomBtn')}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* === WAITING ROOM === */}
        {scene === 'waiting' && room && (() => {
          const missingCount = Math.max(0, room.capacity - room.players.length);
          const totalSeated = room.players.length;
          const botVote = room.botVote;
          const agreedIds = botVote?.agreedPlayerIds ?? [];
          const agreedCount = agreedIds.length;
          const hasVoted = myPlayerId !== null && agreedIds.includes(myPlayerId);
          return (
            <div className="flex h-full flex-col items-center justify-center p-4 overflow-y-auto">
              <div className="w-full max-w-xl rounded-3xl border-2 border-cyan-300/70 bg-gradient-to-b from-sky-800/80 to-blue-950/90 p-6 sm:p-8 shadow-2xl text-center">
                <h1 className="text-2xl sm:text-3xl font-black text-amber-300">{t('waiting.title')}</h1>
                <div className="mt-4 rounded-xl border border-cyan-400/40 bg-[#020B4A] py-4 px-4">
                  <p className="text-xl sm:text-2xl font-extrabold text-cyan-200">
                    {t('waiting.missing', { missing: missingCount })}
                  </p>
                </div>

                {/* System-Triggered Unanimous AI Bot-Fill Voting Banner */}
                {botVote?.active && missingCount > 0 && (
                  <div className="mt-4 rounded-2xl border-2 border-emerald-300/80 bg-gradient-to-r from-emerald-950/90 via-teal-950/90 to-cyan-950/90 p-4 shadow-lg">
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                      <p className="text-xs sm:text-sm font-bold text-emerald-100 text-center sm:text-left leading-relaxed">
                        🤖 {t('waiting.botVotePrompt', { missing: missingCount })}
                      </p>
                      <button
                        type="button"
                        disabled={hasVoted}
                        onClick={() => {
                          if (hasVoted) return;
                          audioEngine.playSfx('KW');
                          transportRef.current?.send({ type: 'vote_fill_bots', payload: {} });
                        }}
                        className={`shrink-0 rounded-full px-5 py-2 text-xs sm:text-sm font-black shadow transition ${
                          hasVoted
                            ? 'border border-slate-500/60 bg-slate-700/80 text-slate-300 cursor-not-allowed'
                            : 'border border-emerald-200 bg-gradient-to-r from-emerald-400 to-teal-400 text-slate-950 hover:brightness-110 active:scale-95 cursor-pointer'
                        }`}
                      >
                        {hasVoted
                          ? `✓ ${t('waiting.botVoteAgreedBtn', { agreed: agreedCount, total: totalSeated })}`
                          : t('waiting.botVoteAgreeBtn', { agreed: agreedCount, total: totalSeated })}
                      </button>
                    </div>
                  </div>
                )}

                {/* Seated Players Pills */}
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {room.players.map((pl) => {
                    const voted = Boolean(botVote?.active && agreedIds.includes(pl.id));
                    return (
                      <span
                        key={pl.id}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold border ${
                          pl.id === myPlayerId
                            ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                            : 'bg-slate-900/70 border-sky-400/40 text-sky-200'
                        }`}
                      >
                        <span>
                          {pl.isBot || pl.nickname
                            ? `${formatPlayerLabel(pl)} (#${pl.id})`
                            : `#${pl.id}`}
                        </span>
                        {voted && (
                          <span
                            className="text-emerald-300 font-black"
                            title={t('waiting.botVoteAgreedBadge')}
                          >
                            ✓
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>

                {/* Live Join/Leave Feed */}
                {waitingFeed.length > 0 && (
                  <div className="mt-4 rounded-xl bg-slate-950/50 p-2.5 text-xs text-sky-200 space-y-1 max-h-24 overflow-y-auto">
                    {waitingFeed.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('KB');
                    transportRef.current?.send({ type: 'leave_room', payload: {} });
                  }}
                  className="mt-6 rounded-full bg-rose-600 hover:bg-rose-500 px-6 py-2.5 text-sm font-bold text-white shadow cursor-pointer"
                >
                  {t('waiting.leaveRoom')}
                </button>
              </div>
            </div>
          );
        })()}

        {/* === OFFLINE SETUP === */}
        {scene === 'offline_setup' && (
          <div className="flex h-full flex-col items-center justify-center p-4 overflow-y-auto">
            <Cube4Logo compact />
            <div className="mt-4 w-full max-w-lg rounded-3xl border-2 border-cyan-300/60 bg-gradient-to-b from-sky-800/70 to-indigo-950/90 p-6 shadow-2xl">
              <div className="flex items-center justify-between mb-3">
                <h1 className="text-xl sm:text-2xl font-black text-amber-300">{t('offline.title')}</h1>
                <button
                  type="button"
                  onClick={disconnectToTitle}
                  className="rounded-full bg-slate-700 hover:bg-slate-600 px-3.5 py-1 text-xs font-bold cursor-pointer"
                >
                  {t('app.back')}
                </button>
              </div>
              <p className="text-xs sm:text-sm text-sky-100/90 mb-5">{t('offline.description')}</p>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-cyan-200 mb-1">
                    {t('lobby.nicknameLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder={t('lobby.nicknamePlaceholder')}
                    className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-cyan-200 mb-1.5">
                    <span>{t('offline.playerCountLabel')}</span>
                    <span className="text-lg font-black text-amber-300">{offlineCount}</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_PLAYERS}
                    max={MAX_PLAYERS}
                    step={1}
                    value={offlineCount}
                    onChange={(e) => setOfflineCount(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                  <div className="relative h-5 mt-1 text-[11px] font-semibold text-slate-300">
                    {[2, 6, 12, 20].map((val) => {
                      const ratio = (val - MIN_PLAYERS) / (MAX_PLAYERS - MIN_PLAYERS);
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setOfflineCount(val)}
                          style={{
                            left: `calc(8px + (100% - 16px) * ${ratio})`,
                          }}
                          className={`absolute top-0 -translate-x-1/2 cursor-pointer transition hover:text-amber-300 ${
                            offlineCount === val ? 'text-amber-300 font-black' : ''
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={launchOfflineMatch}
                  className="w-full rounded-full border-2 border-pink-200 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 py-3 text-base font-black text-white shadow-lg hover:brightness-110 cursor-pointer"
                >
                  {t('offline.startGame')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* === ACTIVE MATCH (CANVAS + HUD) === */}
        {scene === 'playing' && room && myPlayerId !== null && (
          <div className="relative h-full w-full">
            <TableCanvas
              players={room.players}
              myPlayerId={myPlayerId}
              currentTurnPlayerId={room.currentTurnPlayerId}
              isMyTurn={isMyTurn}
              hand={hand}
              pendingHandIndex={pendingHandIndex}
              tableCard={room.tableCard}
              tableCardWasWild={room.tableCardWasWild}
              previousTableCard={previousTableCard}
              previousTableCardWasWild={previousTableCardWasWild}
              remainingSeconds={remainingSeconds}
              lastFx={lastFx}
              yourTurnBannerAtMs={yourTurnBannerAtMs}
              someoneWonAtMs={someoneWonAtMs}
              paused={isPaused}
              disabled={myFinalOutcome !== null}
              emptyTableLabel={t('hud.tableEmpty')}
              timesUpLabel={t('game.timesUp')}
              yourTurnPedestalLabel={t('hud.yourTurnPedestal')}
              yourTurnSplashLabel={t('hud.yourTurnSplash')}
              someoneWonSplashLabel={t('hud.someoneWonSplash')}
              onCardClick={handleCardClick}
              onInspectPlayer={setInspectedInfo}
            />

            {/* Turn Indicator Pill (top-center over wheel) */}
            {turnStatusBanner && (
              <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-10">
                <div
                  className={`rounded-full px-5 py-1.5 text-xs sm:text-sm min-[1200px]:text-base font-black shadow-lg border-2 ${
                    turnStatusBanner.isMine
                      ? 'bg-gradient-to-r from-amber-300 via-yellow-400 to-orange-400 text-slate-950 border-white shadow-amber-400/50 animate-pulse'
                      : 'bg-slate-900/80 text-cyan-200 border-cyan-400/40'
                  }`}
                >
                  {turnStatusBanner.text}
                </div>
              </div>
            )}

            {/* Rich Hover / Front-Focus Player Info Popover */}
            {inspectedInfo && (
              <div
                className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-2xl border-2 border-cyan-300/70 bg-slate-950/92 px-3.5 py-2 text-xs sm:text-sm shadow-2xl backdrop-blur-md transition-all duration-100"
                style={{
                  left: `clamp(110px, ${Math.round(inspectedInfo.anchorX)}px, calc(100% - 110px))`,
                  top: `${Math.max(44, Math.min(180, Math.round(inspectedInfo.anchorY) - 6))}px`,
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-teal-600/90 px-1.5 py-0.5 text-[11px] font-black text-white">
                    #{inspectedInfo.player.id}
                  </span>
                  <span className="font-extrabold text-amber-300 whitespace-nowrap">
                    {formatPlayerLabel(inspectedInfo.player)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-cyan-200 whitespace-nowrap">
                  {inspectedInfo.player.status === 'playing' ? (
                    <>
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-full ${
                          inspectedInfo.player.cardCount <= 1
                            ? 'bg-orange-500 animate-pulse'
                            : inspectedInfo.player.cardCount === 2
                              ? 'bg-yellow-400'
                              : inspectedInfo.player.cardCount === 3
                                ? 'bg-lime-400'
                                : 'bg-emerald-400'
                        }`}
                      />
                      <span className="font-semibold">
                        {t('hud.cardsLeft', { count: inspectedInfo.player.cardCount })}
                      </span>
                    </>
                  ) : inspectedInfo.player.status === 'won' && inspectedInfo.player.rank ? (
                    <span className="font-bold text-amber-300">
                      👑 {t('hud.statusWon', { rank: inspectedInfo.player.rank })}
                    </span>
                  ) : inspectedInfo.player.status === 'forfeited' ? (
                    <span className="text-slate-300">✕ {t('hud.statusForfeited')}</span>
                  ) : (
                    <span>{t('hud.statusWaiting')}</span>
                  )}
                </div>
              </div>
            )}

            {/* X Button (Pause in Offline, Surrender in Online, Leave when Spectating) — ALWAYS above CUT flash! */}
            <button
              type="button"
              onClick={handleTrayCloseClick}
              aria-label={mode === 'offline' ? t('pause.title') : t('surrender.title')}
              className="absolute right-[3.5%] top-[43.5%] max-sm:portrait:top-[34.5%] sm:top-[42.5%] z-30 flex h-9 w-9 sm:h-11 sm:w-11 min-[1200px]:h-12 min-[1200px]:w-12 items-center justify-center rounded-full border-2 border-rose-200 bg-gradient-to-b from-rose-400 to-red-700 text-base sm:text-lg min-[1200px]:text-xl font-black text-white shadow-lg transition hover:scale-105 active:scale-95 cursor-pointer"
            >
              ✕
            </button>

            {/* PASS Button (upper-left beside Table Card on mobile portrait; classic center-bottom on landscape/PC) */}
            {myFinalOutcome === null && (
              <div className="pointer-events-none absolute inset-x-0 bottom-5 sm:bottom-8 min-[1200px]:bottom-11 z-20 flex justify-center sm:pl-[8%] max-sm:portrait:inset-x-auto max-sm:portrait:bottom-auto max-sm:portrait:left-[29%] max-sm:portrait:top-[55%] max-sm:portrait:-translate-x-1/2 max-sm:portrait:-translate-y-1/2">
                <button
                  type="button"
                  disabled={!isMyTurn || isPaused}
                  onClick={handlePassClick}
                  className={`pointer-events-auto rounded-full border-2 px-7 sm:px-9 min-[1100px]:px-12 min-[1500px]:px-14 py-2 sm:py-2.5 min-[1100px]:py-3.5 min-[1500px]:py-4 text-sm sm:text-base min-[1100px]:text-xl min-[1500px]:text-2xl font-black tracking-wider shadow-lg transition ${
                    isMyTurn && !isPaused
                      ? 'border-amber-200 bg-gradient-to-b from-white via-emerald-100 to-emerald-400 text-emerald-950 shadow-emerald-300/60 ring-2 ring-amber-300/70 hover:scale-105 active:scale-95 cursor-pointer'
                      : 'border-slate-500/40 bg-slate-800/60 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {t('game.pass')}
                </button>
              </div>
            )}

            {/* Offline Pause Overlay (with Quit confirmation!) */}
            {isPaused && mode === 'offline' && (
              <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
                {!showOfflineQuitConfirm ? (
                  <>
                    <div className="text-3xl sm:text-5xl font-black tracking-wider text-amber-200 drop-shadow-lg mb-6">
                      {t('pause.title')}
                    </div>
                    <div className="flex gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playSfx('KB');
                          setIsPaused(false);
                          transportRef.current?.setPaused?.(false);
                        }}
                        className="rounded-full border-2 border-yellow-100 bg-gradient-to-b from-amber-200 to-amber-500 px-7 py-2.5 text-base font-black text-slate-950 shadow-lg hover:brightness-110 cursor-pointer"
                      >
                        {t('pause.resume')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playSfx('KB');
                          setShowOfflineQuitConfirm(true);
                        }}
                        className="rounded-full border-2 border-rose-200 bg-gradient-to-b from-rose-400 to-red-600 px-7 py-2.5 text-base font-black text-white shadow-lg hover:brightness-110 cursor-pointer"
                      >
                        {t('pause.quit')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div
                    className="w-full max-w-sm rounded-2xl border-2 border-rose-400/70 bg-slate-900/95 p-6 shadow-2xl text-center"
                    role="dialog"
                    aria-modal="true"
                  >
                    <h2 className="text-xl font-black text-amber-300">
                      {t('pause.quitConfirmTitle')}
                    </h2>
                    <p className="mt-2 text-sm text-slate-300">{t('pause.quitConfirmBody')}</p>
                    <div className="mt-5 flex justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playSfx('KB');
                          setShowOfflineQuitConfirm(false);
                        }}
                        className="rounded-full bg-slate-700 hover:bg-slate-600 px-5 py-2 text-sm font-bold text-white cursor-pointer"
                      >
                        {t('app.cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.playSfx('KB');
                          setShowOfflineQuitConfirm(false);
                          setIsPaused(false);
                          transportRef.current?.send({ type: 'give_up', payload: {} });
                        }}
                        className="rounded-full bg-rose-600 hover:bg-rose-500 px-5 py-2 text-sm font-bold text-white cursor-pointer"
                      >
                        {t('pause.quitConfirmBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Winner Choice Modal: Spectate vs. Leave Early (when >= 2 players still active) */}
            {showWinnerChoiceModal && myFinalOutcome && myFinalOutcome.outcome === 'won' && (
              <div
                className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
                role="dialog"
                aria-modal="true"
              >
                <div className="w-full max-w-md rounded-3xl border-2 border-amber-300 bg-gradient-to-b from-amber-400/95 to-yellow-700/95 p-6 text-center text-slate-950 shadow-2xl">
                  <div className="text-4xl mb-1">👑</div>
                  <h2 className="text-2xl sm:text-3xl font-black">{t('winnerChoice.title')}</h2>
                  <p className="mt-2 text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
                    {t('winnerChoice.body', { rank: myFinalOutcome.rank })}
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playSfx('KB');
                        setShowWinnerChoiceModal(false);
                        setIsSpectating(true);
                      }}
                      className="rounded-full bg-slate-950 hover:bg-slate-800 px-6 py-2.5 text-sm font-black text-amber-200 shadow-lg cursor-pointer"
                    >
                      👁 {t('winnerChoice.spectate')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playSfx('KB');
                        setShowWinnerChoiceModal(false);
                        setIsSpectating(false);
                        transportRef.current?.send({ type: 'leave_room', payload: {} });
                      }}
                      className="rounded-full bg-white/90 hover:bg-white px-6 py-2.5 text-sm font-black text-slate-950 shadow-lg cursor-pointer"
                    >
                      {t('winnerChoice.leave')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Compact Spectating Bar (after winner chooses to keep spectating) */}
            {isSpectating && myFinalOutcome && myFinalOutcome.outcome === 'won' && !showWinnerChoiceModal && (
              <div className="absolute inset-x-4 bottom-6 z-30 mx-auto max-w-md flex items-center justify-between gap-3 rounded-full border-2 border-amber-300 bg-slate-950/90 px-5 py-2.5 shadow-2xl">
                <span className="text-xs sm:text-sm font-black text-amber-300">
                  👑 {t('hud.spectatingBadge', { rank: myFinalOutcome.rank })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('KB');
                    setIsSpectating(false);
                    transportRef.current?.send({ type: 'leave_room', payload: {} });
                  }}
                  className="rounded-full bg-rose-600 hover:bg-rose-500 px-4 py-1 text-xs font-bold text-white cursor-pointer shrink-0"
                >
                  {t('hud.leaveSpectating')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* === POST-GAME RANKING SUMMARY === */}
        {scene === 'summary' && (
          <div className="flex h-full flex-col items-center justify-center p-4 overflow-y-auto">
            <div
              className={`w-full max-w-lg rounded-3xl border-2 p-6 sm:p-7 shadow-2xl text-center ${
                myFinalOutcome?.outcome === 'won'
                  ? 'border-amber-200 bg-gradient-to-b from-amber-400/90 to-yellow-700/95 text-slate-950'
                  : 'border-rose-200/70 bg-gradient-to-b from-rose-900/85 to-slate-900/95 text-white'
              }`}
            >
              <h1 className="text-3xl sm:text-4xl font-black">
                {myFinalOutcome?.outcome === 'won'
                  ? t('summary.winTitle')
                  : myFinalOutcome?.outcome === 'forfeited'
                    ? t('summary.forfeitTitle')
                    : t('summary.loseTitle')}
              </h1>
              {myFinalOutcome && (
                <p className="mt-2 text-base sm:text-lg font-bold opacity-95">
                  {myFinalOutcome.outcome === 'won'
                    ? t('summary.winSubtitle', { rank: myFinalOutcome.rank })
                    : myFinalOutcome.outcome === 'forfeited'
                      ? t('summary.forfeitSubtitle')
                      : t('summary.loseSubtitle', { rank: myFinalOutcome.rank })}
                </p>
              )}

              {rankings.length > 0 && (
                <div className="mt-5 rounded-2xl bg-slate-950/60 p-3 text-left text-white">
                  <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">
                    {t('summary.rankingsTitle')}
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {rankings.map((entry) => (
                      <div
                        key={entry.playerId}
                        className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-sm ${
                          entry.playerId === myPlayerId
                            ? 'bg-amber-400/25 border border-amber-300/60 font-bold'
                            : 'bg-slate-900/70'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-black text-amber-300">
                            {t('summary.rankBadge', { rank: entry.rank })}
                          </span>
                          <span>
                            {entry.isBot || entry.nickname
                              ? `${formatPlayerLabel({
                                  id: entry.playerId,
                                  nickname: entry.nickname,
                                  isBot: entry.isBot,
                                  botIndex: entry.botIndex,
                                })} (#${entry.playerId})`
                              : `#${entry.playerId}`}
                          </span>
                        </span>
                        <span className="text-xs opacity-80">
                          {entry.outcome === 'won'
                            ? '👑'
                            : entry.outcome === 'forfeited'
                              ? '✕'
                              : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {mode === 'online' ? (
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.playSfx('KB');
                      transportRef.current?.send({ type: 'leave_room', payload: {} });
                    }}
                    className="rounded-full bg-slate-950 hover:bg-slate-800 px-6 py-2.5 text-sm font-black text-white shadow cursor-pointer"
                  >
                    {t('summary.returnLobby')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={launchOfflineMatch}
                      className="rounded-full bg-emerald-500 hover:bg-emerald-400 px-6 py-2.5 text-sm font-black text-slate-950 shadow cursor-pointer"
                    >
                      {t('summary.playAgain')}
                    </button>
                    <button
                      type="button"
                      onClick={openOfflineSetup}
                      className="rounded-full bg-slate-950 hover:bg-slate-800 px-5 py-2.5 text-sm font-bold text-white shadow cursor-pointer"
                    >
                      {t('offline.title')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={disconnectToTitle}
                  className="rounded-full bg-slate-800/90 hover:bg-slate-700 px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
                >
                  {t('summary.backTitle')}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Footer Bar (SFX / BGM Mute + Language + Greeting) */}
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-indigo-500/30 bg-[#04093B]/95 px-3 sm:px-5 py-1.5 text-xs sm:text-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.toggleSfxMute();
            }}
            aria-label={t('hud.muteSfx')}
            title={t('hud.muteSfx')}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 font-bold transition cursor-pointer ${
              sfxMuted
                ? 'border-slate-500 bg-slate-800 text-slate-400'
                : 'border-lime-200 bg-gradient-to-b from-lime-400 to-emerald-600 text-slate-950 shadow shadow-lime-500/40'
            }`}
          >
            {sfxMuted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.toggleBgmMute();
            }}
            aria-label={t('hud.muteBgm')}
            title={t('hud.muteBgm')}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 font-bold transition cursor-pointer ${
              bgmMuted
                ? 'border-slate-500 bg-slate-800 text-slate-400'
                : 'border-lime-200 bg-gradient-to-b from-lime-400 to-emerald-600 text-slate-950 shadow shadow-lime-500/40'
            }`}
          >
            {bgmMuted ? '✕' : '♫'}
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('KB');
              toggleLocale();
            }}
            aria-label={t('hud.switchLang')}
            className="rounded-full border border-indigo-400/50 bg-indigo-950 px-3 py-1 text-xs font-bold text-cyan-200 hover:bg-indigo-900 cursor-pointer"
          >
            {locale === 'zh-TW' ? 'EN' : '繁中'}
          </button>
        </div>

        <div className="font-bold text-sky-400 truncate">{myDisplayHeader}</div>
      </footer>

      {/* === MODALS & OVERLAYS === */}

      {/* WILD Card Picker */}
      {wildPickerIndex !== null && room && (
        <WildCardPicker
          tableCard={room.tableCard}
          isMyTurn={isMyTurn}
          onConfirm={handleConfirmWild}
          onCancel={() => setWildPickerIndex(null)}
        />
      )}

      {/* Room Password Prompt */}
      {passwordModalRoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestJoinRoom(passwordModalRoom, passwordPromptVal);
            }}
            className="w-full max-w-md rounded-2xl border border-purple-400/50 bg-slate-900 p-5 shadow-2xl"
          >
            <h2 className="text-lg font-bold text-amber-300">{t('lobby.passwordPromptTitle')}</h2>
            <p className="mt-1 text-sm text-slate-300">
              {t('lobby.passwordPromptBody', { roomName: passwordModalRoom })}
            </p>
            <input
              type="password"
              autoFocus
              value={passwordPromptVal}
              onChange={(e) => setPasswordPromptVal(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white focus:border-purple-400 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('KB');
                  setPasswordModalRoom(null);
                }}
                className="rounded-xl bg-slate-700 hover:bg-slate-600 px-4 py-2 text-sm font-semibold cursor-pointer"
              >
                {t('app.cancel')}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-purple-500 hover:bg-purple-400 px-5 py-2 text-sm font-bold text-white cursor-pointer"
              >
                {t('app.confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Surrender Confirmation (Online Mode) */}
      {showSurrenderDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-rose-400/50 bg-slate-900 p-5 shadow-2xl text-center">
            <h2 className="text-lg font-black text-amber-300">{t('surrender.title')}</h2>
            <p className="mt-2 text-sm text-slate-300">{t('surrender.body')}</p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('KB');
                  setShowSurrenderDialog(false);
                }}
                className="rounded-full bg-slate-700 hover:bg-slate-600 px-5 py-2 text-sm font-bold cursor-pointer"
              >
                {t('app.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('KB');
                  setShowSurrenderDialog(false);
                  transportRef.current?.send({ type: 'give_up', payload: {} });
                }}
                className="rounded-full bg-rose-600 hover:bg-rose-500 px-5 py-2 text-sm font-bold text-white cursor-pointer"
              >
                {t('surrender.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Server URL Settings Modal */}
      {showServerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={saveServerUrl}
            className="w-full max-w-md rounded-2xl border border-cyan-400/40 bg-slate-900 p-5 shadow-2xl"
          >
            <h2 className="text-lg font-bold text-cyan-300">{t('serverModal.title')}</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">{t('serverModal.description')}</p>
            <label className="mt-3 block text-xs font-semibold text-cyan-200">
              {t('serverModal.urlLabel')}
            </label>
            <input
              type="text"
              value={serverUrlDraft}
              onChange={(e) => setServerUrlDraft(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm font-mono text-white focus:border-cyan-400 focus:outline-none"
            />
            <div className="mt-4 flex flex-wrap justify-between gap-2">
              <button
                type="button"
                onClick={resetServerUrl}
                className="rounded-xl border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                {t('app.reset')}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowServerModal(false)}
                  className="rounded-xl bg-slate-700 hover:bg-slate-600 px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  {t('app.cancel')}
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-bold text-slate-950 cursor-pointer"
                >
                  {t('app.save')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification Queue */}
      <ToastQueue items={toasts} onDismiss={dismissToast} />
    </div>
  );
};
