import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/data', () => ({
  addStamps: vi.fn(),
  deleteStamp: vi.fn(),
  setMemo: vi.fn(),
  makeRepeat: vi.fn(),
  skipRepeatDate: vi.fn(),
  endRepeatFrom: vi.fn(),
  subscribeConnected: vi.fn(),
  saveStampType: vi.fn(),
  deleteStampType: vi.fn(),
  reorderStampTypes: vi.fn(),
  updateDisplayName: vi.fn(),
  regenerateInvite: vi.fn(),
  regenerateFeedToken: vi.fn(),
}));

import * as data from '../../src/app/data';
import type { RoomSnapshot } from '../../src/app/data';
import { RoomScreen } from '../../src/app/components/RoomScreen';
import { todayKey } from '../../src/shared/dates';

const db = {} as never;
const user = { uid: 'u1', name: 'トシ（古い名前）' };
const today = todayKey();
const [, tm, td] = today.split('-').map(Number);
const todayLabel = `${tm}月${td}日`;

function makeRoom(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    meta: { name: 'わが家', createdBy: 'u1', createdAt: 1, inviteCode: 'c', feedToken: 't' },
    members: {
      u1: { name: 'トシ', joinedAt: 1 },
      u2: { name: 'ハナ', joinedAt: 2 },
    },
    stampTypes: {
      t2: { emoji: '🍽️', label: 'ごはん', order: 1 },
      t1: { emoji: '🏠', label: '家', order: 0 },
      t3: { emoji: '🏃', label: '運動', order: 2 },
    },
    stamps: {},
    repeats: {},
    ...over,
  };
}

// つながり状態をテストから変えられるようにする
let setConnected: (v: boolean) => void = () => {};

beforeEach(() => {
  vi.mocked(data.addStamps).mockResolvedValue();
  vi.mocked(data.subscribeConnected).mockImplementation((_db, cb) => {
    setConnected = (v) => act(() => cb(v));
    cb(true);
    return () => {};
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('カレンダーとパレット', () => {
  it('パレットで選んで日付をタップすると、その日付とそのスタンプで addStamps を呼ぶ', async () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '🏠 家' }));
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));

    expect(data.addStamps).toHaveBeenCalledWith(
      db,
      'r1',
      today,
      [{ emoji: '🏠', label: '家', order: 0 }],
      { uid: 'u1', name: 'トシ' },
    );
    expect(await screen.findByText(`🏠を${tm}/${td}に押しました`)).toBeInTheDocument();
    // 選んだスタンプは押したあとも選ばれたまま
    expect(screen.getByRole('button', { name: '🏠 家' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('スタンプは一つしか選べない（別のスタンプを選ぶと前の選択は外れる）', async () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    const home = screen.getByRole('button', { name: '🏠 家' });
    const meal = screen.getByRole('button', { name: '🍽️ ごはん' });
    fireEvent.click(home);
    fireEvent.click(meal);
    expect(home).toHaveAttribute('aria-pressed', 'false');
    expect(meal).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    expect(data.addStamps).toHaveBeenCalledWith(
      db,
      'r1',
      today,
      [{ emoji: '🍽️', label: 'ごはん', order: 1 }],
      { uid: 'u1', name: 'トシ' },
    );
    expect(await screen.findByText(`🍽️を${tm}/${td}に押しました`)).toBeInTheDocument();
  });

  it('何も選ばずにスタンプのない日をタップすると「下のスタンプを選んでください」と出る', () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    expect(screen.getByText('下のスタンプを選んでください')).toBeInTheDocument();
    expect(data.addStamps).not.toHaveBeenCalled();
  });

  it('もう一度タップすると選択が外れる', () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    const home = screen.getByRole('button', { name: '🏠 家' });
    fireEvent.click(home);
    expect(home).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(home);
    expect(home).toHaveAttribute('aria-pressed', 'false');
  });

  it('押した人の名前はメンバー一覧の今の名前を出す', () => {
    const room = makeRoom({
      stamps: {
        [today]: {
          s1: { emoji: '🏠', label: '家', uid: 'u2', userName: '旧名', ts: 1 },
          s2: { emoji: '🍽️', label: 'ごはん', uid: 'gone', userName: '退出した人', ts: 2 },
        },
      },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    const cell = screen.getByRole('button', { name: todayLabel }).parentElement!;
    expect(within(cell).getByText('ハナ')).toBeInTheDocument();
    expect(within(cell).queryByText('旧名')).not.toBeInTheDocument();
    // メンバーにいない人は、押したときの名前を出す
    expect(within(cell).getByText('退出した人')).toBeInTheDocument();
  });

  it('くり返しスタンプも表示する', () => {
    const room = makeRoom({
      repeats: {
        rp1: {
          emoji: '🏃', label: '運動', uid: 'u2', userName: 'ハナ', ts: 1,
          weekdays: [0, 1, 2, 3, 4, 5, 6], start: today,
        },
      },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    const cell = screen.getByRole('button', { name: todayLabel }).parentElement!;
    expect(within(cell).getByRole('button', { name: '🏃 運動（ハナ）' })).toBeInTheDocument();
  });

  it('書き込みに失敗したら、元のエラー文は出さず日本語で知らせる', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(data.addStamps).mockRejectedValue(new Error('PERMISSION_DENIED: Permission denied'));
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '🏠 家' }));
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    expect(
      await screen.findByText('スタンプを押せませんでした。通信の状態を確かめて、もう一度ためしてください。'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/PERMISSION_DENIED/)).not.toBeInTheDocument();
    expect(err).toHaveBeenCalled();
  });

  it('月を切り替えられる', () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '次の月' }));
    expect(screen.queryByRole('button', { name: todayLabel })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '今日' }));
    expect(screen.getByRole('button', { name: todayLabel })).toBeInTheDocument();
  });

  it('スタンプをタップするとシートが開く（日付には押さない）', () => {
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '🏠', label: '家', uid: 'u2', userName: 'ハナ', ts: 1, memo: '夜おそい' } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '🏠 家' }));
    fireEvent.click(screen.getByRole('button', { name: '🏠 家（ハナ）' }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByText('夜おそい')).toBeInTheDocument();
    expect(data.addStamps).not.toHaveBeenCalled();
  });

  it('何も選ばずにスタンプのある日をタップすると、その日の一覧が大きく出る', () => {
    const room = makeRoom({
      stamps: {
        [today]: {
          s1: { emoji: '🏠', label: '家', uid: 'u2', userName: 'ハナ', ts: 1, memo: '夜おそい' },
          s2: { emoji: '🍽️', label: 'ごはん', uid: 'u1', userName: 'トシ', ts: 2 },
        },
      },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    const list = screen.getByRole('dialog', { name: `${todayLabel}のスタンプ` });
    expect(within(list).getByRole('button', { name: /🏠 家 ハナ/ })).toBeInTheDocument();
    expect(within(list).getByText('夜おそい')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /🍽️ ごはん トシ/ })).toBeInTheDocument();
    expect(screen.queryByText('下のスタンプを選んでください')).not.toBeInTheDocument();
    expect(data.addStamps).not.toHaveBeenCalled();
  });

  it('一覧の行をタップすると、そのスタンプのシートが開く', () => {
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '🏠', label: '家', uid: 'u1', userName: 'トシ', ts: 1 } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    fireEvent.click(screen.getByRole('button', { name: /🏠 家 トシ/ }));
    expect(screen.queryByRole('dialog', { name: `${todayLabel}のスタンプ` })).not.toBeInTheDocument();
    const sheet = screen.getByRole('dialog', { name: '🏠 家' });
    expect(within(sheet).getByRole('button', { name: '削除' })).toBeInTheDocument();
  });

  it('つながっていないときは案内を出し、つながったら消す', () => {
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    expect(screen.queryByText(/オフライン中/)).not.toBeInTheDocument();
    setConnected(false);
    expect(screen.getByText('⚠️ オフライン中 — 変更はつながったときに反映されます')).toBeInTheDocument();
    setConnected(true);
    expect(screen.queryByText(/オフライン中/)).not.toBeInTheDocument();
  });

  it('つながっていないときに押すと、返事を待たずに案内する', async () => {
    vi.mocked(data.addStamps).mockReturnValue(new Promise(() => {})); // 返事が来ない
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={() => {}} />);
    setConnected(false);
    fireEvent.click(screen.getByRole('button', { name: '🏠 家' }));
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    expect(
      await screen.findByText(`🏠を${tm}/${td}に押しました（つながったときに反映されます）`),
    ).toBeInTheDocument();
  });

  it('つながっていないときのシートの削除は、返事を待たずに閉じる', async () => {
    vi.mocked(data.deleteStamp).mockReturnValue(new Promise(() => {}));
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '🏠', label: '家', uid: 'u1', userName: 'トシ', ts: 1 } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    setConnected(false);
    fireEvent.click(screen.getByRole('button', { name: '🏠 家（トシ）' }));
    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    fireEvent.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('削除しました（つながったときに反映されます）')).toBeInTheDocument();
    expect(data.deleteStamp).toHaveBeenCalledWith(db, 'r1', today, 's1');
  });
});

describe('日の一覧と設定', () => {
  const stampRoom = (withStamp: boolean) =>
    makeRoom({
      stamps: withStamp ? { [today]: { s1: { emoji: '🏠', label: '家', uid: 'u2', userName: 'ハナ', ts: 1 } } } : {},
    });

  it('一覧を開いたまま日のスタンプが0件になっても、あとで追加されたときに勝手に開かない', () => {
    const { rerender } = render(
      <RoomScreen db={db} roomId="r1" room={stampRoom(true)} user={user} onSignOut={() => {}} />,
    );
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    expect(screen.getByRole('dialog', { name: `${todayLabel}のスタンプ` })).toBeInTheDocument();
    rerender(<RoomScreen db={db} roomId="r1" room={stampRoom(false)} user={user} onSignOut={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<RoomScreen db={db} roomId="r1" room={stampRoom(true)} user={user} onSignOut={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('スタンプの種類を削除しても、過去に押したスタンプは表示に残る', () => {
    const room = stampRoom(true);
    room.stampTypes = {}; // 種類は消えたが、スタンプ側に写しがある
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    const cell = screen.getByRole('button', { name: todayLabel }).parentElement!;
    expect(within(cell).getByRole('button', { name: '🏠 家（ハナ）' })).toBeInTheDocument();
  });

  it('⚙️ 設定から設定シートを開き、スタンプの編集へ進める。パレットの＋でも編集が開く', () => {
    const onSignOut = vi.fn();
    render(<RoomScreen db={db} roomId="r1" room={makeRoom()} user={user} onSignOut={onSignOut} />);
    fireEvent.click(screen.getByRole('button', { name: '⚙️ 設定' }));
    expect(screen.getByRole('dialog', { name: '設定' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(onSignOut).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'スタンプの編集' }));
    expect(screen.getByRole('dialog', { name: 'スタンプの編集' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
    fireEvent.click(screen.getByRole('button', { name: 'スタンプを追加' }));
    expect(screen.getByRole('dialog', { name: 'スタンプの編集' })).toBeInTheDocument();
  });

  it('みんなの予定: 名前もis-mineもなく、ラベルは「家族」', () => {
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '✈️', label: '旅行', uid: 'u1', userName: 'トシ', ts: 1, family: true } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    const cell = screen.getByRole('button', { name: todayLabel }).parentElement!;
    const chip = within(cell).getByRole('button', { name: '✈️ 旅行（家族）' });
    expect(chip).not.toHaveClass('is-mine');
    expect(cell.querySelector('.stamp-chip-name')).toBeNull();
    expect(cell.textContent).not.toContain('トシ');
    expect(cell.querySelector('.family-mark')).toBeNull();
  });

  it('みんなの予定: 一覧の行に名前がなく is-mine でもない', () => {
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '✈️', label: '旅行', uid: 'u1', userName: 'トシ', ts: 1, family: true } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: todayLabel }));
    const dialog = screen.getByRole('dialog', { name: `${todayLabel}のスタンプ` });
    const row = within(dialog).getByRole('button', { name: /✈️ 旅行 家族/ });
    expect(row).not.toHaveClass('is-mine');
    expect(dialog.querySelector('.day-row-person')).toBeNull();
    expect(dialog.textContent).not.toContain('トシ');
  });

  it('みんなの予定: 他の人が押したものも、開けばメモ・削除ができて名前は出ない', () => {
    const room = makeRoom({
      stamps: { [today]: { s1: { emoji: '✈️', label: '旅行', uid: 'u2', userName: 'ハナ', ts: 1, family: true } } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '✈️ 旅行（家族）' }));
    const sheet = screen.getByRole('dialog', { name: '✈️ 旅行' });
    expect(within(sheet).getByRole('button', { name: '削除' })).toBeInTheDocument();
    expect(sheet.textContent).not.toContain('ハナ');
  });

  it('みんなの予定の種類: パレットに印が付き、aria-label の最後が（みんなの予定）', () => {
    const room = makeRoom({
      stampTypes: { t1: { emoji: '🏠', label: '家', order: 0 }, t9: { emoji: '✈️', label: '旅行', order: 1, family: true } },
    });
    render(<RoomScreen db={db} roomId="r1" room={room} user={user} onSignOut={() => {}} />);
    const btn = screen.getByRole('button', { name: '✈️ 旅行（みんなの予定）' });
    const mark = btn.querySelector('.family-mark');
    expect(mark).not.toBeNull();
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button', { name: '🏠 家' }).querySelector('.family-mark')).toBeNull();
  });
});
