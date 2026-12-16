'use strict';

const config = {
  initialBalance: 48_151,
  reminderEvery: 5,
  stakes: [20, 50, 200, 1000, 2000, 10000],
  // М. Драконов.xlsx, Лист1!A7:G19. Columns are die faces 1–6.
  payouts: new Map([
    [4, [0, 0, 0, 0, 0.1, 0.2]],
    [5, [0.3, 0.5, 0.7, 0.9, 1.1, 1.3]],
    [6, [1.5, 1.7, 1.9, 2, 2.2, 2.4]],
    [7, [3, 3.5, 4, 4.5, 5, 5.5]],
    [8, [6, 7, 8, 9, 10, 11]],
    [9, [12, 14, 16, 18, 20, 22]],
    [10, [25, 29, 33, 37, 41, 45]],
    [11, [55, 60, 65, 70, 75, 80]],
    [12, [125, 150, 175, 200, 225, 250]],
    [13, [500, 650, 800, 950, 1100, 1250]],
    [14, [1500, 2000, 2500, 3000, 3500, 4000]],
    [15, [4500, 5000, 5500, 6000, 6500, 7000]],
    [16, [7500, 8000, 8500, 9000, 9500, 9999]]
  ]),
};
const stage = document.querySelector('#stage');
const panel = document.querySelector('#panel');
const panelContent = document.querySelector('#panel-content');
const $ = id => document.getElementById(id);
const field = $('field'), stake = $('stake'), balance = $('balance');
const coefficient = $('coef'), statusLabel = $('status'), dice = $('dice');
const previous = $('previous'), next = $('next'), result = $('result');
const increase = $('increase'), decrease = $('decrease'), play = $('play'), auto = $('auto');
const money = amount => amount.toLocaleString('ru-RU') + ' ₽';
const state = {
  stakeIndex: 2, balance: config.initialBalance, history: [], round: null,
  rolling: false, showingResult: false, viewedRoll: 0, autoRemaining: 0, sound: false
};
let audio;
let currentPanel = '';

function die(face) {
  const dots = [[],[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]];
  const contents = face ? dots[face].map(n =>
    '<i style="grid-area:' + Math.ceil(n/3) + '/' + ((n-1)%3+1) + '"></i>').join('') : '?';
  return '<span class="die" role="img" aria-label="' + (face || 'Нет броска') + '">' + contents + '</span>';
}

const chips = config.stakes.map((amount,index) => {
  const button = document.createElement('button');
  button.dataset.action = 'chip';
  button.dataset.index = index;
  button.textContent = money(amount);
  $('chips').append(button);
  return button;
});

const columns = [0,1,2,3].map(i => [i * 100 + 5, 90]);
const rows = columns;
const winRoute = $('win-route');
const tiles = Array.from({length:16}, (_,index) => {
  const button = document.createElement('button');
  button.dataset.action = 'inspect';
  button.dataset.index = index;
  field.append(button);
  const cutout = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  cutout.setAttribute('cx', index % 4 * 100 + 50);
  cutout.setAttribute('cy', Math.floor(index / 4) * 100 + 50);
  cutout.setAttribute('r', 44);
  cutout.setAttribute('fill', 'black');
  $('outside-plates').append(cutout);
  return {button, cutout};
});

function stakeAmount() {
  return config.stakes[state.stakeIndex];
}

function winningPath(rolls, match) {
  const points = [];
  let reverse = false;
  for (const [row, [top, height]] of rows.entries()) {
    const winners = columns.filter((_, col) => rolls[row * columns.length + col] === match);
    if (!winners.length) continue;
    if (reverse) winners.reverse();
    for (const [left, width] of winners) {
      points.push([left + width / 2, top + height / 2]);
    }
    reverse = !reverse;
  }
  return points.length ? 'M' + points.map(point => point.join(' ')).join(' L') : '';
}

function refresh() {
  const round = state.round;
  const locked = state.rolling || state.showingResult || state.autoRemaining > 0;
  stake.textContent = money(stakeAmount());
  balance.textContent = money(state.balance);
  coefficient.textContent = round?.multiplier || '0.0';
  statusLabel.textContent = round ? 'Бросок ' + (state.viewedRoll + 1) : 'Игра не начата';
  const start = state.viewedRoll * 2;
  const pair = round?.order?.slice(start, start + 2) ?? [start, start + 1];
  dice.innerHTML = pair.map(i => die(round?.rolls[i])).join('');
  play.setAttribute('aria-busy', state.rolling || state.showingResult);
  previous.disabled = !round || state.rolling || !state.viewedRoll;
  next.disabled = !round || state.rolling || state.viewedRoll >= 7;
  field.classList.toggle('won', Boolean(round?.payout));
  if (!state.showingResult) result.textContent = '';
  result.classList.toggle('show', state.showingResult && !!round?.payout);
  auto.textContent = state.autoRemaining ? '■ ' + state.autoRemaining : 'Ⓐ';
  increase.disabled = locked || state.stakeIndex === config.stakes.length - 1;
  decrease.disabled = locked || state.stakeIndex === 0;
  play.disabled = locked;
  chips.forEach((button, index) => {
    button.disabled = locked;
    button.setAttribute('aria-pressed', index === state.stakeIndex);
  });
  auto.setAttribute('aria-pressed', state.autoRemaining > 0);
  winRoute.setAttribute('d', round?.multiplier > 0 && !state.rolling
    ? winningPath(round.rolls, round.match) : '');
  tiles.forEach((tile, index) => {
    const revealed = Boolean(round && round.rolls[index] !== undefined);
    tile.button.disabled = !revealed || state.rolling;
    tile.button.setAttribute('aria-label', revealed ? 'Ячейка ' + (index + 1) + ', число ' + round.rolls[index] : 'Ячейка ' + (index + 1));
    tile.button.setAttribute('aria-pressed', revealed && !state.rolling && pair.includes(index));
    const winner = revealed && !state.rolling && round.multiplier > 0 && round.rolls[index] === round.match;
    tile.button.classList.toggle('match', winner);
    tile.cutout.style.display = winner ? '' : 'none';
  });
}

function setTile(index, roll, turn = false) {
  const button = tiles[index].button;
  button.textContent = roll ?? '';
  button.dataset.face = roll ?? '';
  button.classList.toggle('turn', turn);
}

function playTone(frequency) {
  if (!state.sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state !== 'running') return;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(.035, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .12);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + .13);
}

async function settle(round) {
  const frequencies = new Map();
  for (const number of round.rolls) {
    frequencies.set(number, (frequencies.get(number) ?? 0) + 1);
  }
  const multiplierFor = ([value, count]) => config.payouts.get(count)?.[value - 1] ?? 0;
  const [match, count] = [...frequencies].sort((a, b) => multiplierFor(b) - multiplierFor(a) || b[1] - a[1] || b[0] - a[0])[0];
  round.match = match;
  round.count = count;
  round.multiplier = config.payouts.get(count)?.[match - 1] ?? 0;
  round.payout = Math.round(round.stake * round.multiplier);
  state.balance += round.payout;
  state.history.unshift(round);
  state.rolling = false;
  state.showingResult = true;
  refresh();
  if (round.payout) {
    const start = performance.now();
    const countUp = now => {
      if (!state.showingResult || state.round !== round) return;
      const t = Math.min(1, (now - start) / 480);
      result.textContent = '+' + money(Math.round(round.payout * (1 - (1 - t) ** 3))).replace(' ₽', '₽');
      if (t < 1) requestAnimationFrame(countUp);
    };
    requestAnimationFrame(countUp);
  }
  playTone(round.payout ? 660 : 240);
  document.querySelector('#announcement').textContent = round.payout ? 'Выплата ' + money(round.payout) : 'Без выплаты';
  await new Promise(resolve => setTimeout(resolve, round.payout ? 1850 : 450));
  state.showingResult = false;
  refresh();

  if (state.history.length % config.reminderEvery === 0) {
    state.autoRemaining = 0;
    refresh();
    openPanel('reminder');
  } else if (state.autoRemaining > 0) {
    setTimeout(() => {
      if (state.autoRemaining && !panel.open) startRound();
    }, 0);
  }
}

async function startRound() {
  if (state.rolling || state.showingResult) return;
  // The positions are independent of the two dice values in each throw.
  const order = tiles.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const round = { stake: stakeAmount(), rolls: [], order };
  if (round.stake > state.balance) {
    state.autoRemaining = 0;
    refresh();
    openPanel('wallet', true);
    return;
  }
  state.autoRemaining = Math.max(0, state.autoRemaining - 1);
  state.rolling = true;
  state.balance -= round.stake;
  state.round = round;
  state.viewedRoll = 0;
  tiles.forEach((_, index) => setTile(index));
  refresh();
  playTone(330);
  await new Promise(resolve => setTimeout(resolve, 270));
  for (let pair = 0; pair < 8; pair++) {

    state.viewedRoll = pair;
    for (let j = 0; j < 2; j++) {
      const roll = 1 + Math.floor(Math.random() * 6);
      const slot = order[pair * 2 + j];
      round.rolls[slot] = roll;
      setTile(slot, roll, true);
      refresh();
      await new Promise(resolve => setTimeout(resolve, 290));
    }
    refresh();
  }

  await settle(round);
}

function panelButton(action, title, primary = false) {
  return '<button class="panel-button' + (primary ? ' primary' : '') + '" data-action="' + action + '">' + title + '</button>';
}

function openPanel(name, insufficient = false) {
  if (name !== 'auto') {
    state.autoRemaining = 0;
    refresh();
  }
  const history = state.history.map((round, index) =>
    panelButton('history-' + index, 'Раунд ' + (state.history.length - index) +
      ' · ' + money(round.stake) + ' → ' + money(round.payout))).join('');
  const payouts = [1,2,3,4,5,6].map(face => {
    const rows = [...config.payouts].filter(([, values]) => values[face - 1]);
    return '<tbody>' + rows.map(([count, values], i) =>
      '<tr>' + (i ? '' : '<th scope="rowgroup" rowspan="' + rows.length + '">' + die(face) + '</th>') +
      '<td>' + count + '</td><td>' + values[face - 1].toFixed(2) + '</td></tr>').join('') + '</tbody>';
  }).join('');
  const screens = {
    payouts: ['Совпадения', '<table><thead><tr><th>Кубик</th><th>Совпадения</th><th>Коэффициент</th></tr></thead>' + payouts + '</table>'],
    menu: ['Меню', panelButton('rules', 'Правила игры') + panelButton('training', 'Обучение') +
      panelButton('payouts', 'Совпадения') + panelButton('full', 'Полный экран') + panelButton('history', 'История') + panelButton('wallet', 'Демо-баланс') +
      panelButton('sound', 'Звук: ' + (state.sound ? 'вкл.' : 'выкл.'))],
    rules: ['Правила игры', '<h3>1. Условие выигрыша</h3><p>Ставка выигрывает, если хотя бы одно значение от 1 до 4 выпадает пять или более раз либо значение 5 или 6 выпадает четыре или более раз.</p><h3>2. Порядок игры</h3><p>Чтобы сделать ставку, выберите её сумму и нажмите кнопку «Ставка».</p><p>В каждом раунде учитываются результаты 8 бросков двух кубиков на турнирах по нардам. Каждый бросок даёт два значения. Всего на игровом поле последовательно отображаются 16 значений. Раунд завершается после отображения всех значений.</p><h3>3. Расчёт выигрыша</h3><p>По завершении раунда система подсчитывает, сколько раз выпало каждое значение кубика от 1 до 6, и определяет соответствующие коэффициенты по таблице «Совпадения». Если выигрышным условиям соответствуют несколько значений кубика, для расчёта выигрыша выбирается наибольший коэффициент. Коэффициенты не суммируются.</p><p>Сумма выигрыша равна сумме ставки, умноженной на наибольший коэффициент. При равных коэффициентах выбирается значение с большим количеством совпадений, а при равном количестве совпадений — большее значение кубика.</p><p>Например, если значение 6 выпало 12 раз, этому количеству соответствует коэффициент 250, сумма выигрыша равна сумме ставки, умноженной на 250.</p><p>Если каждое значение кубиков от 1 до 4 выпало не более четырех раз, а для значения кубиков 5 и 6 не более трех, ставка проигрывает.</p><h3>4. Источник результатов</h3><p>Для расчёта ставок используются результаты бросков кубиков, зафиксированные во время матчей турниров Федерации нард России.</p><h3>5. Возврат ставки и история раундов</h3><p>При прекращении передачи данных о бросках, приостановке или отмене матча сумма ставки возвращается автоматически.</p><p>Результаты прошедших раундов доступны в разделе «История».</p><p><strong>Демоверсия:</strong> броски моделируются случайно, подключение к турнирам и автоматический возврат при остановке реального матча не реализованы. Средства виртуальные.</p>' + panelButton('payouts', 'Совпадения')],
    training: ['Обучение', '<ol><li>Выберите сумму ставки.</li><li>Нажмите «Ставка», чтобы открыть 16 значений от 1 до 6 (8 пар кубиков).</li><li>После раунда выберите ячейку или используйте стрелки, чтобы посмотреть пару кубиков.</li></ol>' + panelButton('close', 'Понятно', true)],
    history: ['История демо', history || '<p>Завершённых раундов пока нет.</p>'],
    wallet: ['Демо-баланс', (insufficient ? '<p>Для этой ставки не хватает средств.</p>' : '') +
      '<p>Доступно ' + money(state.balance) + ' виртуальных средств.</p>' +
      (state.rolling ? '' : panelButton('reset', 'Восстановить до ' + money(config.initialBalance), true))],
    auto: ['Автоигра', '<p>Запустить серию виртуальных раундов с текущей ставкой ' + money(stakeAmount()) + '?</p>' +
      panelButton('auto-3', '3 раунда', true) + panelButton('auto-5', '5 раундов')],
    reminder: ['Продолжить демо?', '<p>Можно сыграть ещё или открыть экран перехода в режим «На деньги».</p>' +
      panelButton('close', 'Продолжить демо', true) + panelButton('money', 'На деньги')],
    money: ['Войдите, чтобы играть на деньги', '<p>Это автономное демо. Для авторизации и игры на деньги требуется подключение к игровой платформе.</p>' +
      panelButton('close', 'Продолжить демо', true)],
    home: ['Египет 4×4', panelButton('close', 'Вернуться к игре', true) + panelButton('rules', 'Правила игры')],
  };
  currentPanel = name;
  document.querySelector('#panel-title').textContent = screens[name][0];
  panelContent.innerHTML = screens[name][1];
  panelContent.scrollTop = 0;
  if (!panel.open) panel.showModal();
  panel.querySelector('button').focus();
}

function viewRound(round) {
  state.round = round;
  state.viewedRoll = 7;
  round.rolls.forEach((roll, index) => setTile(index, roll));
  refresh();
}

stage.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, index } = button.dataset;
  switch (action) {
    case 'increase': state.stakeIndex += 1; break;
    case 'decrease': state.stakeIndex -= 1; break;
    case 'chip': state.stakeIndex = Number(index); break;
    case 'play': startRound(); return;
    case 'previous': state.viewedRoll -= 1; break;
    case 'next': state.viewedRoll += 1; break;
    case 'inspect': state.viewedRoll = Math.floor(state.round.order.indexOf(Number(index)) / 2); break;
    case 'close': panel.close(); return;
    case 'demo': if (panel.open) panel.close(); return;
    case 'wallet': openPanel('wallet'); return;
    case 'reset':
      if (state.rolling) return;
      state.balance = config.initialBalance;
      panel.close();
      break;
    case 'auto':
      if (state.autoRemaining) state.autoRemaining = 0;
      else if (!state.rolling && !state.showingResult) openPanel('auto');
      break;
    case 'auto-3':
    case 'auto-5':
      if (state.rolling || currentPanel !== 'auto') return;
      state.autoRemaining = Number(action.slice(-1));
      panel.close();
      startRound();
      return;
    case 'full':
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        document.querySelector('#announcement').textContent = 'Полный экран недоступен в этом браузере.';
      }
      return;
    case 'sound':
      state.sound = !state.sound;
      if (state.sound && window.AudioContext) {
        audio ??= new AudioContext();
        await audio.resume();
        playTone(440);
      }
      openPanel('menu');
      return;
    default:
      if (action.startsWith('history-')) {
        if (state.rolling || state.showingResult) return;
        const round = state.history[Number(action.slice(8))];
        if (round) viewRound(round);
        panel.close();
      } else {
        openPanel(action);
      }
      return;
  }
  refresh();
  chips[state.stakeIndex].scrollIntoView({block:"nearest", inline:"nearest"});
});


refresh();
