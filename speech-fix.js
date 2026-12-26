/* 말하기 1·2·3단계 + 마이크 6초 대기. index.html의 </body> 바로 위에서 불러옵니다. */
(function () {
  const SILENCE_MS = 6000, MAX_MS = 60000, BTN = "발화 완료 확인";
  const el = (id) => document.getElementById(id);
  const isSpeaking = (q) => q && !["choice", "grammar_quiz", "pair_match"].includes(q.type) && !!q.targetSentence;
  const hideSkip = () => { el("btn-skip").style.display = "none"; };

  const css = document.createElement("style");
  css.textContent = ".tool-row .mini-btn:nth-child(2){display:none}";
  document.head.appendChild(css);

  /* ---------- 마이크 ---------- */
  let session = null;
  const micStatus = (t) => { const s = el("mic-status"); if (s) s.innerText = t; };

  function endSession(showResult) {
    const s = session;
    if (!s) return;
    session = null;
    clearTimeout(s.idle); clearTimeout(s.max);
    isRecognizing = false;
    try { recognition && recognition.abort(); } catch (e) {}
    const b = el("btn-mic"); if (b) b.classList.remove("listening");
    if (!showResult || micManualEdited) return;
    react("idle");
    const text = snapToExpected(el("speech-input").value.trim(), getExpectedText());
    if (text) { el("speech-input").value = text; highlightKeywords(text); renderRecognizedStatus(text); }
    else micStatus("목소리가 들리지 않았어요. 🎙️를 다시 눌러 말해 보세요.");
  }

  function waitSilence() {
    clearTimeout(session.idle);
    session.idle = setTimeout(() => endSession(true), SILENCE_MS);
  }

  function listen() {
    const s = session;
    if (!s) return;
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Rec();
    recognition = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = !/iPad|iPhone|iPod/.test(navigator.userAgent);
    let current = "";
    rec.onresult = (ev) => {
      if (session !== s || micManualEdited) return;
      current = Array.from(ev.results).map(r => r[0].transcript.trim()).join(" ");
      const text = (s.saved + " " + current).trim();
      el("speech-input").value = text;
      highlightKeywords(text);
      micStatus(`🎙️ 듣는 중… "${text}"`);
      waitSilence();
    };
    rec.onerror = (ev) => {
      if (session !== s || ev.error === "no-speech" || ev.error === "aborted") return;
      endSession(false);
      micStatus(`마이크를 쓸 수 없어요 (${ev.error}). 마이크 권한을 확인하거나 키보드 마이크·직접 입력을 사용해 주세요.`);
    };
    rec.onend = () => {
      if (session !== s) return;
      s.saved = (s.saved + " " + current).trim();
      setTimeout(() => { if (session === s) listen(); }, 150);
    };
    try { rec.start(); } catch (e) { endSession(true); }
  }

  abortRecognition_ = function () { endSession(false); };

  toggleSpeechRecognition = function () {
    if (session) { endSession(true); return; }
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
      micStatus("이 브라우저에서는 키보드 마이크를 사용해 주세요."); el("speech-input").focus(); return;
    }
    try { window.speechSynthesis.cancel(); } catch (e) {}
    micManualEdited = false;
    session = { saved: "" };
    isRecognizing = true;
    el("btn-mic").classList.add("listening");
    el("speech-input").value = ""; highlightKeywords("");
    react("listen");
    micStatus("🎙️ 듣고 있어요. 6초 동안 조용하면 자동으로 끝나요.");
    session.max = setTimeout(() => endSession(true), MAX_MS);
    waitSilence();
    listen();
  };

  /* ---------- 1·2·3단계 ---------- */
  function speakStep(step) {
    const q = activeList[currentIdx], isQ = q.type === "question_build";
    endSession(false);
    currentStageMode = "step" + step;
    el("chunk-area").style.display = "none";
    el("speaking-area").style.display = "block";
    el("result-box").style.display = "none";
    el("speech-input").value = "";
    micManualEdited = false;
    refreshInAppTip(); setMicStatusDefault(isQ); react("idle");
    el("my-instruction").innerText = step === 2
      ? "2단계: 섞인 핵심 단어를 보고 문장을 말해 보세요."
      : "3단계: 최소 힌트만 보고 기억해서 말해 보세요.";
    let words = (q.keywords && q.keywords.length) ? q.keywords : (q.chunks || q.targetSentence.split(/\s+/));
    words = shuffleStrictly([...words]);
    if (step === 3) words = words.slice(0, Math.min(3, Math.max(2, Math.ceil(words.length * 0.35))));
    el("key-tags-container").innerHTML = words
      .map(w => `<span class="key-tag">${esc(isQ ? toLowerHint(w) : w)}</span>`).join("");
    el("btn-check").style.display = "block";
    el("btn-check").disabled = false;
    el("btn-check").innerText = BTN;
    el("btn-next").style.display = "none";
    hideSkip();
  }
  window.goStep = speakStep;

  function showResult(passed, html, step) {
    const box = el("result-box");
    box.className = passed ? "box-correct" : "box-wrong";
    if (step < 3) {
      html += `<br><button type="button" class="btn btn-check" style="margin-top:10px;width:100%" onclick="goStep(${step + 1})">${step + 1}단계로 가기 →</button>`;
    }
    box.innerHTML = html;
    box.style.display = "block";
    if (step < 3) { el("btn-check").style.display = "none"; hideSkip(); }
    else showNextButton();
  }

  function finish(q, passed, html, step) {
    if (!passed || step === 3) recordOutcome(q, passed);
    setMyExpression(passed ? "happy" : "thinking");
    showResult(passed, html, step);
  }

  const originalRecord = recordOutcome;
  recordOutcome = function (q, passed) {
    if (!passed && q._failed) return;
    if (!passed) q._failed = true;
    originalRecord(q, passed);
  };

  const originalLoad = loadQuestion;
  loadQuestion = function () {
    endSession(false);
    const q = activeList[currentIdx];
    q._failed = false;
    originalLoad();
    if (!isSpeaking(q)) return;
    const bag = (a) => normalizeText(a.join(" ")).split(" ").sort().join(" ");
    const whole = bag([q.targetSentence]);
    const chunks = [q.chunks, q.fallbackChunks].find(c => c && c.length && bag(c) === whole)
      || q.targetSentence.split(/\s+/);
    renderDragBoard(chunks, q.type === "question_build");
    el("my-instruction").innerText = "1단계: " + formatInstruction(q, q.type === "question_build") + " (단어를 배열해 문장 만들기)";
    hideSkip();
  };

  const originalCheck = checkAnswer;
  checkAnswer = function () {
    const q = activeList[currentIdx];
    if (busy) return;
    if (!isSpeaking(q)) { originalCheck(); return; }
    unlockSfxOnce();
    const target = q.targetSentence;
    const model = (s) => `"${esc(s)}" ${audioBtn(s)}`;

    if (currentStageMode === "drag") {
      const chips = [...document.querySelectorAll("#slot .slot-chip")];
      if (!chips.length) { notify("단어를 탭해서 문장을 완성해 주세요!"); return; }
      const ok = normalizeText(chips.map(c => c.innerText).join(" ")) === normalizeText(target);
      finish(q, ok, `${ok ? "✅ 1단계 완성!" : "❌ 어순을 확인해 보세요."}<br>${model(target)}<br>${esc(q.explanation || "")}`, 1);
      return;
    }

    const step = currentStageMode === "step3" ? 3 : 2;
    const raw = el("speech-input").value.trim();
    if (!raw) { notify("영어로 말하거나 입력해 주세요!"); return; }
    endSession(false);
    const text = micManualEdited ? raw : snapToExpected(raw, target);
    el("speech-input").value = text;
    const sm = sentenceMatch(text, target);
    if (sm.expLen >= 2 && sm.score >= 0.85 && sm.extra <= Math.ceil(sm.expLen * 0.5)) {
      finish(q, true, `✅ <strong>완벽해요!</strong><br>${model(target)}`, step);
      return;
    }

    const lock = (on) => { busy = on; el("btn-check").disabled = on; el("btn-back").disabled = on; el("btn-check").innerText = on ? "AI Coach 분석 중..." : BTN; };
    lock(true);
    apiPost({
      action: "evaluate", quizId: QUIZ_ID, token: TOKEN, spokenText: text,
      partnerSpeech: q.partnerSpeech || "", targetSentence: target,
      keywordsJson: JSON.stringify(q.keywords || []), level: STUDENT_LEVEL, goals: STUDENT_GOALS
    }).then((res) => {
      lock(false);
      if (activeList[currentIdx] !== q) return;
      const ok = Boolean(res && res.passed);
      const note = res && res.fallback ? "<br><em>(AI 채점이 일시적으로 불가해 임시 채점했어요)</em>" : "";
      finish(q, ok, `${ok ? "✅ 좋아요!" : "❌ AI Coach 피드백"}<br>${esc((res && res.feedback) || "")}<br>${model((res && res.upgraded) || target)}${note}`, step);
    }).catch(() => {
      lock(false);
      notify("채점 서버에 연결하지 못했어요. 잠시 후 다시 눌러 주세요.");
    });
  };

  const originalSkip = skipQuestion;
  skipQuestion = function () {
    if (isReviewRound) nextQuestion(); else originalSkip();
  };
})();
