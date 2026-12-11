import {
  ALL_REGULAR_CARDS,
  CARD_BACK_FILENAME,
  WILD_FRAME_FILENAMES,
  cardCodeToFilename,
  isWildCard,
} from '@cube4/shared';

class CardAssetStore {
  private images = new Map<string, HTMLImageElement>();
  private started = false;

  preloadAll(): void {
    if (this.started || typeof Image === 'undefined') return;
    this.started = true;

    const files = new Set<string>([
      CARD_BACK_FILENAME,
      ...WILD_FRAME_FILENAMES,
      ...ALL_REGULAR_CARDS.map((c) => cardCodeToFilename(c)),
    ]);

    for (const filename of files) {
      this.getOrLoad(filename);
    }
  }

  private getOrLoad(filename: string): HTMLImageElement {
    let img = this.images.get(filename);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.src = `./assets/cards/${filename}`;
      this.images.set(filename, img);
    }
    return img;
  }

  getCardImage(cardCode: number): HTMLImageElement | null {
    const filename = isWildCard(cardCode)
      ? WILD_FRAME_FILENAMES[0]
      : cardCodeToFilename(cardCode);
    const img = this.getOrLoad(filename);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  getWildFrame(frameIndex: number): HTMLImageElement | null {
    const filename = WILD_FRAME_FILENAMES[frameIndex % WILD_FRAME_FILENAMES.length]!;
    const img = this.getOrLoad(filename);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  getCardBack(): HTMLImageElement | null {
    const img = this.getOrLoad(CARD_BACK_FILENAME);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
}

export const cardAssetStore = new CardAssetStore();
