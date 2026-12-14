function showAnswerFeedback(correct, chosen, counts) {
  const card = document.getElementById('card');
  for (const button of card.querySelectorAll('.opt')) {
    const id = Number(button.dataset.id);
    button.classList.add('locked', id === correct ? 'is-correct' : id === chosen ? 'is-wrong' : 'dim');
    button.setAttribute('aria-disabled', 'true');
    if (id === correct || id === chosen) {
      const label = id === correct ? 'Đáp án đúng' : 'Bạn chọn sai';
      button.setAttribute('aria-label', `${button.textContent.trim()} · ${label}`);
    }
  }
  const note = card.querySelector('.note');
  if (chosen !== undefined) note.classList.add(chosen === correct ? 'ok' : 'bad');
  note.querySelector('span').textContent = chosen === undefined ? 'Bạn chưa trả lời câu này.'
    : chosen === correct ? 'Chính xác!' : `Chưa đúng — đáp án đúng là ${correct}.`;
  if (!counts) return;
  const done = counts.total - counts.blank;
  const progress = document.querySelector('#bar .progress');
  progress.title = `Đã trả lời ${done}/${counts.total}`;
  progress.querySelector('i').style.width = `${done / counts.total * 100}%`;
  progress.nextElementSibling.textContent = `Đã làm ${done}/${counts.total}`;
}
