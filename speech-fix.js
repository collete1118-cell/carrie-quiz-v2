/* 말하기 1·2·3단계 + 아이폰/아이패드 고음질 음성(Ava) + 아이패드 마이크 안정화
   index.html의 </body> 바로 위에서 불러옵니다. */
(function () {
  const SILENCE_MS = 6000, MAX_MS = 60000, BTN = "발화 완료 확인";
  const el = (id) => document.getElementById(id);
  const isSpeaking = (q) => q && !["choice", "grammar_quiz", "pair_match"].includes(q.type) && !!q.targetSentence;
  const hideSkip = () => { const b = el("btn-skip"); if (b) b.style.display = "none"; };
  const isAppleTouch = () =>
    /iPad|iPhone|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const css = document.createElement("style");
  css.textContent = ".tool-row .mini-btn:nth-child(2){display:none}";
  document.head.appendChild(css);

  /* ---------- 음성 합성: 문장 테트리스(speech.ts)와 동일한 iOS/iPadOS 고음질 방식 ---------- */
  const FIX_ROBOT_RE =
    /\b(Reed|Eddy|Flo|Grandma|Grandpa|Rocko|Sandy|Shelley|Fred|Albert|Ralph|Junior|Kathy|Bahh|Bells|Boing|Bubbles|Cellos|Bad News|Good News|Deranged|Hysterical|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|eSpeak|Compact)\b/i;

  function isHqVoiceFix(v) {
    const meta = `${(v && v.name) || ""} ${(v && v.voiceURI) || ""}`;
    if (/compact/i.test(meta)) return false;
    return (
      /(natural|neural|online|premium|enhanced|siri|고품질|프리미엄)/i.test(meta) ||
      /^Google /i.test(String((v && v.name) || "")) ||
      (v && v.localService === false)
    );
  }

  function scoreVoiceFix(v, want) {
    const n = String((v && v.name) || "");
    const meta = `${n} ${(v && v.voiceURI) || ""}`;
    const l = String((v && v.lang) || "").replace("_", "-");
    if (!/^en([-_]|$)/i.test(l) || FIX_ROBOT_RE.test(n) || /compact/i.test(meta)) return -2000;
    const g = guessVoiceGender(v);
    let s = 0;
    if (g === want) s += 300;
    else if (g && g !== want) s -= 600;
    if (/natural|neural|online/i.test(meta)) s += 130;
    if (/premium|enhanced|siri|고품질|프리미엄/i.test(meta)) s += 115;
    if (/Google UK English (Male|Female)/i.test(n)) s += 100;
    if (/^Google US English$/i.test(n)) s += 95;
    if (v.localService === false) s += 25;
    if (/\b(Ava|Zoe|Joelle|Allison|Nicky|Samantha|Serena|Karen|Moira|Tessa|Aaron|Alex|Daniel|Evan|Nathan|Arthur|Oliver|Tom)\b/i.test(n)) {
      s += /premium|enhanced|siri|natural|neural|고품질|프리미엄/i.test(meta) ? 45 : 20;
    }
    if (/^en-US$/i.test(l)) s += 14;
    else if (/^en-(GB|AU|CA)$/i.test(l)) s += 10;
    else s += 4;
    return s;
  }

  let _fixTtsTimer = null;
  let _fixUtters = [];

  speakText = function (rawText, charKind, slotRole) {
    if (!("speechSynthesis" in window) || !rawText) return;
    const clean = String(rawText).replace(/[가-힣ㄱ-ㅎㅏ-ㅣ]/g, "").replace(/["“”]/g, "").trim();
    if (!clean) return;
    try {
      clearTimeout(_fixTtsTimer);
      const synth = window.speechSynthesis;
      const needCancel = synth.speaking || synth.pending;
      if (needCancel) synth.cancel();

      const role = slotRole || "coach";
      const kind = charKind || (role === "me" ? STUDENT_KIND : COACH_KIND);
      const animElId = role === "me" ? "me-char-box" : "coach-box";
      const animKind = role === "me" ? STUDENT_KIND : COACH_KIND;
      const animEl = el(animElId);
      const restoreMood = role === "me"
        ? ((animEl && animEl.dataset.mood && animEl.dataset.mood !== "talk") ? animEl.dataset.mood : sceneMeMood)
        : coachBase;

      const doSpeak = () => {
        try {
          if (typeof synth.resume === "function") synth.resume();
          const voices = synth.getVoices() || [];
          const ios = isAppleTouch();
          const ranked = (want) => voices
            .map(v => ({ v, sc: scoreVoiceFix(v, want) }))
            .filter(x => x.sc > -500)
            .sort((a, b) => b.sc - a.sc)
            .map(x => x.v);

          const females = ranked("female");
          const males = ranked("male");
          const hqFemales = females.filter(isHqVoiceFix);
          const hqMales = males.filter(isHqVoiceFix);
          const usHqFemale = hqFemales.find(v => /^en-US$/i.test(v.lang.replace("_", "-"))) || null;

          const isKid = (kind === "kid");
          const wantMale = (kind === "boy" || isKid);
          const isFemaleStudent = (kind === "girl2" || (role === "me" && kind === "girl"));

          let chosenVoice = null;
          let pitch = 1.0;
          let rate = 0.94;

          if (ios) {
            // 아이폰·아이패드: 확인된 고음질 음성만 지정, 숨겨져 있으면 null로 두어 시스템 설정 음성(Ava 프리미엄) 사용
            pitch = 1.0;
            rate = 1.0;
            if (wantMale) {
              chosenVoice = hqMales[0] || null;
            } else {
              chosenVoice = usHqFemale || hqFemales[0] || null;
            }
          } else {
            if (isKid) {
              chosenVoice = hqMales.find(v => /\b(Evan|Nathan|Aaron|Liam|Ryan|Andrew|Guy|Oliver)\b/i.test(v.name)) || males[0] || females[0] || null;
              pitch = 1.05;
              rate = 0.98;
            } else if (wantMale) {
              chosenVoice = males[0] || females[0] || null;
            } else if (isFemaleStudent) {
              const f1 = usHqFemale || females[0] || null;
              chosenVoice = hqFemales.find(v => !f1 || v.name !== f1.name) || f1 || males[0] || null;
            } else {
              chosenVoice = usHqFemale || females[0] || males[0] || null;
            }
          }

          const chunks = (clean.match(/[^.!?;]+[.!?;]*/g) || [clean]).map(s => s.trim()).filter(Boolean);
          _fixUtters = [];

          chunks.forEach((txt, i) => {
            const u = new SpeechSynthesisUtterance(txt);
            _fixUtters.push(u);
            if (chosenVoice) {
              u.voice = chosenVoice;
              u.lang = chosenVoice.lang || "en-US";
            } else {
              u.lang = "en-US";
            }
            u.rate = rate;
            u.pitch = pitch;
            u.volume = 1.0;
            if (i === 0) u.onstart = () => setChar(animElId, animKind, "talk");
            if (i === chunks.length - 1) u.onend = () => { setChar(animElId, animKind, restoreMood); _fixUtters = []; };
            u.onerror = () => { setChar(animElId, animKind, restoreMood); _fixUtters = []; };
            synth.speak(u);
          });
        } catch (e2) {}
      };

      if (needCancel) _fixTtsTimer = setTimeout(doSpeak, 70);
      else doSpeak();
    } catch (e) {}
  };

  /* ---------- 마이크 (아이패드 오디오 충돌 방지 + 6초 대기) ---------- */
  let session = null;
  let micStartTimer = null;
  const micStatus = (t) => { const s = el("mic-status"); if (s) s.innerText = t; };

  function stopAllAudioForMic() {
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    try {
      if (typeof SFX_POOL !== "undefined" && SFX_POOL) {
        Object.keys(SFX_POOL).forEach(k => {
          try { SFX_POOL[k].pause(); SFX_POOL[k].currentTime = 0; } catch (e2) {}
        });
      }
    } catch (e) {}
  }

  function endSession(showResult) {
    clearTimeout(micStartTimer);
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
    if (!session) return;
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
    rec.continuous = !isAppleTouch();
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
      setTimeout(() => { if (session === s) listen(); }, isAppleTouch() ? 260 : 150);
    };
    try { rec.start(); } catch (e) { endSession(true); }
  }

  abortRecognition_ = function () { endSession(false); };

  toggleSpeechRecognition = function () {
    if (session) { endSession(true); return; }
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
      micStatus("이 브라우저에서는 키보드 마이크를 사용해 주세요."); el("speech-input").focus(); return;
    }
    stopAllAudioForMic();
    micManualEdited = false;
    session = { saved: "" };
    isRecognizing = true;
    el("btn-mic").classList.add("listening");
    el("speech-input").value = ""; highlightKeywords("");
    react("listen");
    micStatus("🎙️ 듣고 있어요. 6초 동안 조용하면 자동으로 끝나요.");
    session.max = setTimeout(() => endSession(true), MAX_MS);
    waitSilence();
    if (isAppleTouch()) {
      micStartTimer = setTimeout(() => { if (session) listen(); }, 250);
    } else {
      listen();
    }
  };

  /* ---------- 1·2·3단계 (+ 상단 Step 배지 동기화) ---------- */
  function speakStep(step) {
    const q = activeList[currentIdx], isQ = q.type === "question_build";
    endSession(false);
    currentStageMode = "step" + step;

    const tagEl = el("tag");
    if (tagEl && !isReviewRound) {
      tagEl.innerText = step === 2 ? "Step 2 · 말하기" : "Step 3 · 자립 발화";
      tagEl.className = "tag " + (step === 2 ? "tag-step2" : "tag-step3");
    }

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
