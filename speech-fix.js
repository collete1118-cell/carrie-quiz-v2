/* v9: 말하기 1·2·3단계 맞춤 복습 로직 + 캐리(iOS Ava 프리미엄 = 문장 테트리스 방식) / 학생 성별·단계별 자연 음성 + 아이패드 마이크 안정화 */
(function () {
  const SILENCE_MS = 6000, MAX_MS = 60000, BTN = "발화 완료 확인";
  const el = (id) => document.getElementById(id);
  const isSpeaking = (q) => q && !["choice", "grammar_quiz", "pair_match"].includes(q.type) && !!q.targetSentence;
  const hideSkip = () => { const b = el("btn-skip"); if (b) b.style.display = "none"; };
  const isAppleTouch = () =>
    /iPad|iPhone|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const VDEBUG = new URLSearchParams(window.location.search).get("vdebug") === "1";

  const css = document.createElement("style");
  css.textContent = ".tool-row .mini-btn:nth-child(2){display:none}";
  document.head.appendChild(css);

  /* ---------- 음성 합성: 캐리(iOS는 문장 테트리스와 동일하게 시스템 Ava 프리미엄 사용) + 학생(성별·단계별 분리) ---------- */
  const FIX_ROBOT_RE =
    /\b(Reed|Eddy|Flo|Grandma|Grandpa|Rocko|Sandy|Shelley|Fred|Albert|Ralph|Junior|Kathy|Bahh|Bells|Boing|Bubbles|Cellos|Bad News|Good News|Deranged|Hysterical|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|eSpeak)\b/i;

  function guessGenderFix(v) {
    const n = String((v && v.name) || "");
    if (/^Google US English$/i.test(n) || /Google UK English Female/i.test(n)) return "female";
    if (/Google UK English Male/i.test(n)) return "male";
    if (/\bfemale\b|en-(us|gb)-x-(sfg|tpf|gba)|voice\s*(1|3)\b|\b(ava|zoe|joelle|allison|nicky|samantha|serena|stephanie|karen|moira|tessa|kate|martha|catherine|matilda|victoria|aria|jenny|emma|michelle|sonia|libby|zira|hazel|susan|joanna|kendra|kimberly|salli|ivy|amy|olivia|nova)\b/i.test(n)) return "female";
    if (/\bmale\b|en-(us|gb)-x-(iom|iol|tpd|gbd|rjs)|voice\s*(2|4)\b|\b(aaron|alex|daniel|evan|nathan|arthur|oliver|tom|lee|malcolm|jamie|rishi|gordon|david|mark|guy|andrew|brian|christopher|eric|steffan|ryan|george|james|matthew|liam|noah|roger|davis)\b/i.test(n)) return "male";
    return "";
  }

  function isCompactVoice(v) {
    const meta = `${(v && v.name) || ""} ${(v && v.voiceURI) || ""}`;
    if (/siri/i.test(meta)) return false;
    return /compact|eloquence/i.test(meta);
  }

  function isHqVoiceFix(v) {
    if (!v || isCompactVoice(v)) return false;
    const n = String(v.name || "");
    const meta = `${n} ${v.voiceURI || ""}`;
    return (
      /(premium|enhanced|natural|neural|online|siri|프리미엄|고품질|향상)/i.test(meta) ||
      /^Google /i.test(n) ||
      v.localService === false
    );
  }

  function baseVoiceName(v) {
    return String((v && v.name) || "").replace(/\s*\(.*?\)\s*/g, "").trim().toLowerCase();
  }

  function scoreVoiceFix(v, want) {
    const n = String((v && v.name) || "");
    const meta = `${n} ${(v && v.voiceURI) || ""}`;
    const l = String((v && v.lang) || "").replace("_", "-");
    if (!/^en([-_]|$)/i.test(l) || FIX_ROBOT_RE.test(n)) return -2000;

    const g = guessGenderFix(v);
    let s = 0;
    if (g === want) s += 300;
    else if (g && g !== want) s -= 600;

    if (isCompactVoice(v)) {
      s -= 150;
    } else {
      if (/premium|프리미엄/i.test(meta)) s += 260;
      if (/enhanced|고품질|향상/i.test(meta)) s += 240;
      if (/natural|neural|online/i.test(meta)) s += 230;
      if (/siri/i.test(meta)) s += 210;
      if (/Google UK English (Male|Female)/i.test(n)) s += 190;
      if (/^Google US English$/i.test(n)) s += 185;
      if (v.localService === false) s += 40;
    }

    if (/\b(Ava|Zoe|Joelle|Allison|Nicky|Samantha|Serena|Karen|Moira|Tessa|Martha|Kate|Daniel|Aaron|Alex|Evan|Nathan|Arthur|Oliver|Tom|Gordon|Rishi)\b/i.test(n)) {
      s += isHqVoiceFix(v) ? 50 : 20;
    }

    if (/^en-US$/i.test(l)) s += 14;
    else if (/^en-(GB|AU|IE|CA)$/i.test(l)) s += 10;
    else s += 4;
    return s;
  }

  function getUniqueRankedVoices(voices, want) {
    const sorted = voices
      .map(v => ({ v, sc: scoreVoiceFix(v, want) }))
      .filter(x => x.sc > 0)
      .sort((a, b) => b.sc - a.sc)
      .map(x => x.v);

    const seen = new Set();
    const out = [];
    for (const v of sorted) {
      const key = baseVoiceName(v);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(v);
      }
    }
    return out;
  }

  function getCurrentStepIndex() {
    if (currentStageMode === "step3") return 2;
    if (currentStageMode === "step2") return 1;
    return 0;
  }

  if ("speechSynthesis" in window) {
    try { window.speechSynthesis.getVoices(); } catch (e) {}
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
          const stepIdx = getCurrentStepIndex();
          const isMaleStudent = (kind === "boy" || kind === "kid");

          const females = getUniqueRankedVoices(voices, "female");
          const males = getUniqueRankedVoices(voices, "male");
          const hqFemales = females.filter(isHqVoiceFix);
          const hqMales = males.filter(isHqVoiceFix);

          // 캐리 목소리:
          // - iOS/iPadOS: 고음질 Ava/US여성이 목록에 있으면 사용, 숨겨져 있으면 null로 비워 시스템 기본(Ava 프리미엄) 사용 (기계음 Samantha 절대 선택 안 함)
          // - PC/Android: Ava 우선 → 고음질 여성 → 일반 여성
          const carrieVoice = ios
            ? (hqFemales.find(v => /\bava\b/i.test(v.name)) ||
               hqFemales.find(v => /^en-US$/i.test(String(v.lang || "").replace("_", "-"))) ||
               hqFemales[0] ||
               null)
            : (hqFemales.find(v => /\bava\b/i.test(v.name)) ||
               hqFemales[0] ||
               females[0] ||
               null);

          let chosenVoice = null;
          let pitch = 1.0;
          let rate = ios ? 1.0 : 0.94;

          if (role === "coach") {
            chosenVoice = carrieVoice;
          } else if (isMaleStudent) {
            const malePool = (hqMales.length ? hqMales : males).slice(0, 3);
            chosenVoice = malePool.length ? malePool[stepIdx % malePool.length] : null;
          } else {
            // 여학생: 기계음 Samantha 및 캐리 목소리 제외, 자연스러운 다른 여성 음성(Karen, Moira 등) 순환
            const otherHqFemales = hqFemales.filter(v => !/\bsamantha\b/i.test(v.name) && (!carrieVoice || v.name !== carrieVoice.name));
            const otherFemales = females.filter(v => !/\bsamantha\b/i.test(v.name) && (!carrieVoice || v.name !== carrieVoice.name));
            const femalePool = (otherHqFemales.length ? otherHqFemales : otherFemales).slice(0, 3);
            chosenVoice = femalePool.length ? femalePool[stepIdx % femalePool.length] : carrieVoice;
          }

          if (VDEBUG) {
            const st = el("mic-status");
            const vLabel = chosenVoice ? chosenVoice.name : "시스템기본(Ava)";
            if (st) st.innerText = `[v9 음성확인] ${role}(${stepIdx + 1}단계): ${vLabel}`;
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

  /* ---------- 1·2·3단계 렌더링 & 재도전 ---------- */
  function renderStep1(q) {
    endSession(false);
    const isQ = q.type === "question_build";
    const bag = (a) => normalizeText(a.join(" ")).split(" ").sort().join(" ");
    const whole = bag([q.targetSentence]);
    const chunks = [q.chunks, q.fallbackChunks].find(c => c && c.length && bag(c) === whole)
      || q.targetSentence.split(/\s+/);
    renderDragBoard(chunks, isQ);
    el("result-box").style.display = "none";
    el("btn-check").style.display = "block";
    el("btn-check").disabled = false;
    el("btn-check").innerText = "정답 확인";
    el("btn-next").style.display = "none";
    react("idle");
    el("my-instruction").innerText = "1단계: " + formatInstruction(q, isQ) + " (단어를 배열해 문장 만들기)";
    const tagEl = el("tag");
    if (tagEl && isReviewRound) {
      tagEl.innerText = "🔥 오답 복습 · 1단계";
      tagEl.className = "tag tag-review";
    }
    hideSkip();
  }

  function speakStep(step) {
    const q = activeList[currentIdx], isQ = q.type === "question_build";
    endSession(false);
    currentStageMode = "step" + step;

    const tagEl = el("tag");
    if (tagEl) {
      if (isReviewRound) {
        tagEl.innerText = `🔥 오답 복습 · ${step}단계`;
        tagEl.className = "tag tag-review";
      } else {
        tagEl.innerText = step === 2 ? "Step 2 · 말하기" : "Step 3 · 자립 발화";
        tagEl.className = "tag " + (step === 2 ? "tag-step2" : "tag-step3");
      }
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

  window.retryStep = function (step) {
    const q = activeList[currentIdx];
    if (!q) return;
    if (step === 1) renderStep1(q);
    else speakStep(step);
  };

  function finish(q, passed, html, step) {
    setMyExpression(passed ? "happy" : "thinking");
    const box = el("result-box");
    box.className = passed ? "box-correct" : "box-wrong";

    if (isReviewRound) {
      if (!passed) {
        html += `<br><button type="button" class="btn btn-check" style="margin-top:10px;width:100%" onclick="retryStep(${step})">🔄 ${step}단계 다시 도전하기</button>`;
        box.innerHTML = html;
        box.style.display = "block";
        el("btn-check").style.display = "none";
        hideSkip();
      } else if (step < 3) {
        html += `<br><button type="button" class="btn btn-check" style="margin-top:10px;width:100%" onclick="goStep(${step + 1})">${step + 1}단계로 가기 →</button>`;
        box.innerHTML = html;
        box.style.display = "block";
        el("btn-check").style.display = "none";
        hideSkip();
      } else {
        box.innerHTML = html;
        box.style.display = "block";
        showNextButton();
      }
      try { box.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}
      return;
    }

    if (!passed) {
      if (!q._retryFromStep || step < q._retryFromStep) {
        q._retryFromStep = step;
        if (typeof baseQuestions !== "undefined" && baseQuestions[q._idx]) {
          baseQuestions[q._idx]._retryFromStep = step;
        }
      }
      recordOutcome(q, false);

      if (step === 2) {
        html += `<br><button type="button" class="btn btn-check" style="margin-top:10px;width:100%" onclick="goStep(3)">🔥 3단계까지 연습해 보기 →</button>`;
        box.innerHTML = html;
        box.style.display = "block";
        el("btn-check").style.display = "none";
        hideSkip();
      } else {
        box.innerHTML = html;
        box.style.display = "block";
        showNextButton();
      }
    } else {
      if (step < 3) {
        html += `<br><button type="button" class="btn btn-check" style="margin-top:10px;width:100%" onclick="goStep(${step + 1})">${step + 1}단계로 가기 →</button>`;
        box.innerHTML = html;
        box.style.display = "block";
        el("btn-check").style.display = "none";
        hideSkip();
      } else {
        recordOutcome(q, true);
        box.innerHTML = html;
        box.style.display = "block";
        showNextButton();
      }
    }
    try { box.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}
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
    if (!isReviewRound) {
      q._failed = false;
      q._retryFromStep = null;
    }
    originalLoad();
    if (!isSpeaking(q)) return;
    const savedStep = q._retryFromStep || (typeof baseQuestions !== "undefined" && baseQuestions[q._idx] && baseQuestions[q._idx]._retryFromStep) || 1;
    const startStep = isReviewRound ? savedStep : 1;
    if (startStep === 2 || startStep === 3) {
      speakStep(startStep);
    } else {
      renderStep1(q);
    }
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
      const failNote = isReviewRound
        ? "통과할 때까지 1단계를 다시 도전해요!"
        : "마지막 오답 복습에서 1단계부터 다시 나와요";
      const msg = ok
        ? `✅ <strong>1단계 완성!</strong><br>${model(target)}<br>${esc(q.explanation || "")}`
        : `❌ <strong>어순을 다시 확인해 보세요.</strong> (${failNote})<br><strong>정답:</strong> ${model(target)}<br>${esc(q.explanation || "")}`;
      finish(q, ok, msg, 1);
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
      const failNote = isReviewRound
        ? `통과할 때까지 ${step}단계를 다시 도전해요!`
        : (step === 2
          ? "마지막 복습에서 2단계부터 다시 나와요 · 우선 3단계까지 연습해 봐요"
          : "마지막 복습에서 3단계부터 다시 나와요");
      const head = ok ? "✅ <strong>좋아요!</strong>" : `❌ <strong>AI Coach 피드백</strong> (${failNote})`;
      finish(q, ok, `${head}<br>${esc((res && res.feedback) || "")}<br>${model((res && res.upgraded) || target)}${note}`, step);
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
