import { useCallback, useMemo } from 'react';
import { AccountDataEvent } from 'neurone/lib/api/types';
import { putAccountData } from 'neurone/lib/api/matrix/client/v3/user';
import { parseMatrixResp, printMatrixError } from 'neurone/lib/matrix-request';
import { ClientContext } from '../../client/context';
import {
  FavoriteGif,
  FavoritesStore,
  getGifFavorites,
  toggleGifFavorite,
} from '../plugins/gif-favorites';
import { useAccountDataEvents } from './storage/useAccountData';

const makeStore = (
  events: AccountDataEvent[],
  writeContent: FavoritesStore['writeContent']
): FavoritesStore => {
  const contents = new Map(events.map((event) => [event.type, event.content]));
  return {
    readContent: <T>(type: string) => contents.get(type) as T | undefined,
    writeContent: async (type, content) => {
      await writeContent(type, content);
      contents.set(type, content);
    },
  };
};

const writers = new WeakMap<ClientContext, Promise<void>>();
export const useGifFavorites = (): FavoriteGif[] => {
  const result = useAccountDataEvents();
  return useMemo(
    () => getGifFavorites(makeStore(result.value ?? [], async () => undefined)),
    [result.value]
  );
};
export const useIsGifFavorite = (id: string): boolean =>
  useGifFavorites().some((gif) => gif.id === id || gif.sendUrl === id);
export const useGifFavoriteIds = (favorites: FavoriteGif[]): Set<string> =>
  useMemo(() => new Set(favorites.flatMap((gif) => [gif.id, gif.sendUrl])), [favorites]);
export const useToggleGifFavorite = (ct: ClientContext) =>
  useCallback(
    (gif: FavoriteGif) => {
      const next = (writers.get(ct) ?? Promise.resolve())
        .catch(() => undefined)
        .then(async () => {
          const objects = await ct.storage.accountData.read.getAll();
          const store = makeStore(
            objects.map((obj) => obj.event),
            async (type, content) => {
              const response = await ct.requestAuthJSON(
                putAccountData({
                  pathParams: { userId: ct.session.userId, type },
                  body: content,
                })
              );
              const [error] = await parseMatrixResp(response);
              if (error) throw new Error(printMatrixError(error));
              await ct.storage.accountData.write.put({ id: type, event: { type, content } });
            }
          );
          await toggleGifFavorite(store, gif);
        });
      writers.set(ct, next);
      return next;
    },
    [ct]
  );
