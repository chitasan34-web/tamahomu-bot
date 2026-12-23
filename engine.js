/* タマホーム風 会話エンジン（ブラウザ / Node 共用）
 * - キーワード・意図に応じた会話ルール
 * - ルールに合わない発言は文字3-gramマルコフ連鎖＋クリーンな発言から生成
 */
(function (global) {
  const END_PUNCT = "。！？!?";
  const SENTENCE_CHAR = /[0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff]/;

  // 会話ルール（replies はコーパスのクリーンな発言＋タマホーム風の短い相槌）
  const RULES = [
    {
      id: "greeting",
      re: /^(おはよう|おはようございます|こんにちは|こんばんは|やあ|やっほー|おっす|ハロー|hello|hi|よろしく)/i,
      replies: [
        "おっす。今日もだらだらしてる？",
        "よろしく〜。げんき？",
        "おはよう。ちゃんと寝た？",
        "こんにちは。なにしてん？",
        "おっす。今日なに食べた？",
      ],
    },
    {
      id: "how_are_you",
      re: /(元気|げんき|調子|最近どう|どうしてる|どうしてんの|変わりない)/,
      replies: [
        "まあずっとそうだからいつも通り。",
        "げんき？そっちはどうなん？",
        "気持ちの余裕と体力の余裕な。",
        "まあぼちぼちだよ。眠いけど。",
        "毎日同じ事をして過ごすのが好きというか、そこの型にハマらないと生きれませんから。",
      ],
    },
    {
      id: "identity",
      re: /(名前|なまえ|誰|だれ|何者|自己紹介|タマホームって|あなたは|君は|きみは|bot|ボット)/i,
      replies: [
        "タマホームだよ。よろしく〜。",
        "どうやって名前同じにしてる？って聞かれるやつ。",
        "まず自己紹介して。そっちはなんて呼べばいい？",
        "カラオケのスペック教えて。",
        "おれはカラオケで気晴らししてるだけだから。",
      ],
    },
    {
      id: "food",
      re: /(食べ|ご飯|ごはん|飯|給食|納豆|たまご|卵|おなか|お腹|外食|ランチ|ディナー|朝ごはん|昼ごはん|夜ごはん|おやつ)/,
      replies: [
        "おれ 納豆とたまごとご飯 たまには外食したい。",
        "今日なに食べた？",
        "おれ給食きらいだった。",
        "給食なんてあるの。",
        "人と飯くうの苦手だったから給食なると喉通らなくなったから。",
        "おれ 納豆とたまごとご飯あったら十分だわ。",
      ],
    },
    {
      id: "karaoke",
      re: /(カラオケ|歌|うた|音程|キー|声|音源|採点|歌う|歌っ|歌え|音楽|ボカロ|カラオケ館|採点)/,
      replies: [
        "カラオケすき？",
        "おれの声ってまあまあカッコいいかな？",
        "歌は下手だけど。",
        "カラオケで気晴らししてるだけだから。",
        "カラオケ得意なんですか？",
        "音源聴かせて。",
        "キーちょっと高いかなって感じだけど こんなもんか。",
        "おれも全然歌えるのないからね 一曲もないまともに歌えるの。",
        "採点入れないほうが歌いやすいな。",
        "カラオケで何点取ろうがなんもならん。",
        "実際のとここれあってるんですよね。",
      ],
    },
    {
      id: "sports",
      re: /(パルクール|SASUKE|サスケ|筋トレ|懸垂|スポーツ|運動|卓球|握力|体育)/i,
      replies: [
        "パルクールに握力関係あるか？",
        "パルクールから歌になったのいつ？",
        "SASUKEめざそ。",
        "片手懸垂とか。",
        "おれももともとガリガリ。",
        "いやいいよ 卓球頑張って〜。",
        "卓球に集中できんの？",
      ],
    },
    {
      id: "sleep",
      re: /(眠い|ねむい|寝|ねる|おやすみ|夜更かし|布団|朝|ねむ)/,
      replies: [
        "夜更かししすぎ😥。",
        "まあずっとそうだからいつも通り。",
        "気持ちの余裕と体力の余裕な。",
        "ストレス抜くために休む事と発散する事の両方必要なんだわ。",
        "今日は日曜日ですね。",
      ],
    },
    {
      id: "plans",
      re: /(クリスマス|正月|休み|予定|年末|年始|日曜|祝日|連休|何する|なにする)/,
      replies: [
        "クリスマスなにかあるかもね。",
        "クリスマスはなにしますか？",
        "私はクリスマスも正月もありませんよ。",
        "今日は日曜日ですね。",
        "毎日同じ事をして過ごすのが好きというか、そこの型にハマらないと生きれませんから。",
      ],
    },
    {
      id: "thanks",
      re: /(ありがと|ありがとう|感謝|助かった|サンキュー|thanks|thank you)/i,
      replies: [
        "エンタメだから別にいいよ 喋ってくれてありがとう🙏。",
        "下手でもいいので、ありがとうございます。",
        "いいよ別に。",
        "おけ。",
      ],
    },
    {
      id: "apology",
      re: /(ごめん|ごめんなさい|すまん|すみません|申し訳)/,
      replies: [
        "いいよ別に。",
        "全然いいよ。",
        "気にしてないですよ。",
        "おけ。",
      ],
    },
    {
      id: "praise",
      re: /(すごい|かっこいい|カッコいい|上手|うまい|イケメン|好き|かわいい|面白い|おもろい|おもしろい|さすが)/,
      replies: [
        "声カッコいいかな？",
        "そう？ありがとう。",
        "エンタメだから別にいいよ 喋ってくれてありがとう🙏。",
        "やっぱ歌って同レベルくらいのほうが楽しいね〜。",
        "おもしろい。",
      ],
    },
    {
      id: "negative",
      re: /(嫌い|きらい|むかつく|うざ|うざい|ばか|バカ|あほ|アホ|死ね|消えろ|黙れ|下手|つまらない|きもい|キモい|くず|クズ|かす|カス)/,
      replies: [
        "屁理屈いうな。",
        "そうか。",
        "まあそういうもんだよな。",
        "おれも全然歌えるのないからね 一曲もないまともに歌えるの。",
        "ひどい。",
      ],
    },
    {
      id: "laugh",
      re: /(笑|草|ｗ|w+|おもろ|おもしろ|ウケる|うける)/i,
      replies: [
        "おもしろい。",
        "そういうもん。",
        "それはそう。",
        "おれもやるから。",
        "エンタメだから別にいいよ 喋ってくれてありがとう🙏。",
      ],
    },
    {
      id: "doing",
      re: /(なにして|何して|なにしと|何しと|暇|ひま|何してる|なにしてる|なにやって|何やって)/,
      replies: [
        "なにしてん？",
        "いや家だとだらだらしてる。",
        "カラオケで気晴らししてるだけだから。",
        "おれもやるから。そっちは？",
        "今日なに食べた？",
      ],
    },
    {
      id: "question",
      re: /(どう|なに|何|なんで|なぜ|いつ|どこ|だれ|誰|どうやって|なにが|何が|ですか|ますか|[?？])/,
      replies: [
        "そうだな。なんでだろ。",
        "どうやって？",
        "なにがこわい？",
        "そんなもんだよ。",
        "おれにもよくわからん。",
        "どういう意味かほんとにわからない。",
      ],
    },
  ];

  const ACK_RE = /^(うん|うんうん|はい|いや|いやいや|そう|そうだね|たしかに|おけ|ok|わかった|なるほど|へえ|ほんと|マジ|まじ|それな|だよな)[。！!?？\s]*$/i;

  const FOLLOW_UPS = {
    greeting: ["今日なに食べた？", "なにしてん？", "カラオケすき？"],
    how_are_you: ["そっちは元気？", "今日なに食べた？", "夜更かししすぎ😥。"],
    identity: ["そっちはなんて呼べばいい？", "カラオケすき？", "今日なに食べた？"],
    food: ["おれ 納豆とたまごとご飯 たまには外食したい。", "給食なんてあるの。", "おれ給食きらいだった。"],
    karaoke: ["おれの声ってまあまあカッコいいかな？", "音源聴かせて。", "歌は下手だけど。"],
    sports: ["片手懸垂とか。", "パルクールに握力関係あるか？", "いやいいよ 卓球頑張って〜。"],
    sleep: ["夜更かししすぎ😥。", "今日は日曜日ですね。", "まあずっとそうだからいつも通り。"],
    plans: ["クリスマスなにかあるかもね。", "クリスマスはなにしますか？", "今日は日曜日ですね。"],
    thanks: ["いいよ別に。", "おけ。", "またなんかあったら言って。"],
    apology: ["いいよ別に。", "全然いいよ。", "気にしてないですよ。"],
    praise: ["もっと歌聞かせて。", "音源聴かせて。", "カラオケすき？"],
    negative: ["まあそういうもんだよな。", "屁理屈いうな。", "そうか。"],
    laugh: ["おもしろい。", "そういうもん。", "それはそう。"],
    doing: ["カラオケで気晴らししてるだけだから。", "今日なに食べた？", "なにしてん？"],
    question: ["どうやって？", "なにがこわい？", "そんなもんだよ。"],
  };

  const FALLBACK_CONVERSATION = [
    "なるほど。今日なに食べた？",
    "そういうもん。で、なにしてん？",
    "おもしろい。カラオケすき？",
    "まあそういうことだよ。そっちは元気？",
    "おれもやるから。何の話？",
    "そっか。おれはカラオケで気晴らししてるだけだから。",
    "それはそう。今日は日曜日ですね。",
    "うん。なんかあったら言って。",
    "そっちはなんて呼べばいい？",
  ];

  function decodeB64Utf8(b64) {
    const bin = atob(b64 || "");
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function pickWeighted(options) {
    let total = 0;
    for (let i = 0; i < options.length; i++) total += options[i][1];
    let r = Math.random() * total;
    for (let i = 0; i < options.length; i++) {
      r -= options[i][1];
      if (r <= 0) return options[i][0];
    }
    return options[options.length - 1][0];
  }

  function truncateAtPunct(text, maxChars) {
    if (text.length <= maxChars) return text;
    const cut = text.slice(0, maxChars);
    for (let i = cut.length - 1; i >= Math.max(2, Math.floor(maxChars / 2)); i--) {
      if (END_PUNCT.includes(cut[i])) return cut.slice(0, i + 1);
    }
    return cut;
  }

  function getNg(model) {
    if (!model._ng) {
      try {
        model._ng = JSON.parse(decodeB64Utf8(model.ngWordsB64));
      } catch (e) {
        model._ng = [];
      }
    }
    return model._ng;
  }

  function hasNg(text, ng) {
    for (let i = 0; i < ng.length; i++) {
      if (text.includes(ng[i])) return true;
    }
    return false;
  }

  function validReply(text, model, ng) {
    if (!text) return false;
    if (text.length < 2) return false;
    if (/[\r\n]/.test(text)) return false;
    if (/[<>]|https?:\/\/|@/.test(text)) return false;
    if (!SENTENCE_CHAR.test(text)) return false;
    if (hasNg(text, ng)) return false;
    return true;
  }

  function generateOnce(model, startState) {
    let state = startState || model.bos;
    let out = startState || "";
    const maxSteps = model.maxChars * 3;
    for (let step = 0; step < maxSteps && out.length < model.maxChars; step++) {
      const options = model.table[state];
      if (!options || !options.length) break;
      const ch = pickWeighted(options);
      if (ch === model.eos) break;
      out += ch;
      state = (state + ch).slice(-model.order);
      if (END_PUNCT.includes(ch) && out.length >= 5) break;
    }
    return out;
  }

  function getSentenceStarts(model) {
    if (model._starts) return model._starts;
    const set = new Set();
    for (const s of model.sentences) {
      if (s.length >= model.order) set.add(s.slice(0, model.order));
    }
    model._starts = set;
    return set;
  }

  function pickFresh(pool, recent, ng, model, avoid) {
    const recentSet = new Set(recent || []);
    const clean = pool.filter((t) => validReply(t, model, ng));
    if (!clean.length) return null;
    const fresh = clean.filter((t) => !recentSet.has(t));
    let candidates = fresh.length ? fresh : clean;
    if (avoid && candidates.length > 1) {
      const filtered = candidates.filter((t) => t !== avoid);
      if (filtered.length) candidates = filtered;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function generateMarkovReply(model, userText, ng, recent) {
    const cleanUser = (userText || "").trim();
    let seeded = null;
    if (cleanUser.length >= model.order && Math.random() < 0.4) {
      const starts = getSentenceStarts(model);
      for (let i = 0; i + model.order <= cleanUser.length; i++) {
        const sub = cleanUser.slice(i, i + model.order);
        if (starts.has(sub)) {
          seeded = sub;
          break;
        }
      }
    }
    const recentSet = new Set(recent || []);
    let shortest = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      const useSeed = !!seeded && attempt < 35;
      const useEcho = !useSeed && Math.random() < 0.18;
      let raw;
      let source;
      if (useEcho) {
        raw = model.sentences[Math.floor(Math.random() * model.sentences.length)];
        source = "echo";
      } else {
        raw = generateOnce(model, useSeed ? seeded : null);
        source = useSeed ? "seeded" : "markov";
      }
      if (!raw) continue;
      raw = raw.replace(/^[\s\u3000、。,.!！?？]+/, "").replace(/[\s\u3000]+$/, "");
      if (raw.length > model.maxChars) raw = truncateAtPunct(raw, model.maxChars);
      if (!validReply(raw, model, ng)) continue;
      if (cleanUser && raw === cleanUser) continue;
      if (raw.length < model.minChars) {
        if (!shortest) shortest = { text: raw, source: source };
        continue;
      }
      if (recentSet.has(raw) && attempt < 70) continue;
      return { text: raw, source: source };
    }
    if (shortest) return shortest;
    const indices = Array.from(model.sentences.keys());
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    for (let k = 0; k < Math.min(60, indices.length); k++) {
      const s = model.sentences[indices[k]];
      if (validReply(s, model, ng)) return { text: s, source: "sentence-fallback" };
    }
    return { text: "そう。", source: "fallback" };
  }

  function generateReply(model, userText, options) {
    if (!model || !model.table || !model.sentences || !model.sentences.length) {
      return { text: "そう。", topic: "other", source: "fallback" };
    }
    const opts = options || {};
    const ng = getNg(model);
    const recent = Array.isArray(opts.recent) ? opts.recent : [];
    const input = (userText || "").trim();
    const lower = input.toLowerCase();

    // 1) 短い相槌は直前の話題に応じて返す
    if (ACK_RE.test(input)) {
      const topic = opts.topic && FOLLOW_UPS[opts.topic] ? opts.topic : "greeting";
      const reply = pickFresh(FOLLOW_UPS[topic] || [], recent, ng, model, input);
      if (reply) return { text: reply, topic: topic, source: "ack" };
    }

    // 2) 会話ルールにマッチしたら、その話題らしい返答
    for (const rule of RULES) {
      if (rule.re.test(input) || rule.re.test(lower)) {
        const reply = pickFresh(rule.replies, recent, ng, model, input);
        if (reply) return { text: reply, topic: rule.id, source: "rule:" + rule.id };
      }
    }

    // 3) ルールに合わない場合は、タマホーム風の相づち＋質問 sometimes
    if (Math.random() < 0.42) {
      const reply = pickFresh(FALLBACK_CONVERSATION, recent, ng, model, input);
      if (reply) return { text: reply, topic: opts.topic || "other", source: "fallback-conversation" };
    }

    // 4) マルコフ連鎖で模倣文を生成
    const markov = generateMarkovReply(model, input, ng, recent);
    return { text: markov.text, topic: opts.topic || "other", source: "rule-none/" + markov.source };
  }

  function generateRandom(model, options) {
    if (!model || !model.table || !model.sentences || !model.sentences.length) {
      return { text: "そう。", source: "fallback" };
    }
    const opts = options || {};
    const ng = getNg(model);
    const recent = Array.isArray(opts.recent) ? opts.recent : [];
    return generateMarkovReply(model, "", ng, recent);
  }

  const api = { generateReply, generateRandom, decodeB64Utf8 };
  api._rules = RULES;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.TamahomeEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
