
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { SUPPORTED_LANGUAGES, TranslationRecord } from './types';
import { db } from './db';
import { translateText, speakText } from './gemini';
import { 
  Languages, 
  Volume2, 
  History, 
  Trash2, 
  ArrowRightLeft, 
  Copy, 
  Check, 
  Sparkles,
  Cloud,
  Database,
  Eraser,
  ArrowRight,
  Mic,
  MicOff,
  Download,
  Info
} from 'lucide-react';

const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

const App: React.FC = () => {
  const [isStarted, setIsStarted] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('es');
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [history, setHistory] = useState<TranslationRecord[]>([]);
  const [isCopied, setIsCopied] = useState(false);
  const [fetchType, setFetchType] = useState<'cloud' | 'local' | 'hybrid' | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallBadge, setShowInstallBadge] = useState(false);
  
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const loadHistory = useCallback(async () => {
    const items = await db.getRecentHistory(30);
    setHistory(items);
  }, []);

  useEffect(() => {
    if (isStarted) loadHistory();
  }, [isStarted, loadHistory]);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
      setShowInstallBadge(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  useEffect(() => {
    if (SpeechRecognition) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;
      recognitionRef.current.lang = sourceLang === 'auto' ? 'es-ES' : sourceLang;

      recognitionRef.current.onresult = (event: any) => {
        let fullTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          fullTranscript += event.results[i][0].transcript;
        }
        setSourceText(prev => prev + fullTranscript);
      };

      recognitionRef.current.onerror = () => setIsListening(false);
      recognitionRef.current.onend = () => setIsListening(false);
    }
  }, [sourceLang]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
      setShowInstallBadge(false);
    }
  };

  const toggleListening = () => {
    if (!SpeechRecognition) return alert("Tu navegador no soporta dictado por voz.");
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleTranslate = async () => {
    const input = sourceText.trim();
    if (!input) return;
    
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    }

    setIsLoading(true);
    setFetchType(null);
    setDetectedLang(null);

    try {
      let currentSource = sourceLang;
      if (sourceLang === 'auto') {
        const detection = await translateText(input.split(' ')[0], 'auto', targetLang);
        currentSource = detection.detectedSourceLang;
        setDetectedLang(currentSource);
      }

      const tokens: string[] = input.match(/[\wáéíóúñ]+|[^\w\s]|\s+/gi) || [];
      const wordsOnly: string[] = Array.from(new Set(tokens.filter(t => /[\wáéíóúñ]+/gi.test(t)).map((w: string) => w.toLowerCase())));
      
      const localCache = await db.findManyCached(wordsOnly, currentSource, targetLang);
      const missingWords: string[] = wordsOnly.filter(w => !localCache.has(w));
      let finalParts: string[] = [];
      let usedCloud = false;

      if (missingWords.length > 0) {
        usedCloud = true;
        const missingText = missingWords.join(', ');
        const response = await translateText(missingText, currentSource, targetLang);
        const translatedWords = response.translatedText.split(',').map(w => w.trim());
        
        for (let i = 0; i < missingWords.length; i++) {
          const original: string = missingWords[i];
          const translated: string = translatedWords[i] || original;
          localCache.set(original, translated);
          await db.saveTranslation({
            sourceText: original,
            translatedText: translated,
            sourceLang: currentSource,
            targetLang: targetLang,
            timestamp: Date.now()
          });
        }
      }

      tokens.forEach(token => {
        const lowerToken = token.toLowerCase();
        if (localCache.has(lowerToken)) {
          finalParts.push(localCache.get(lowerToken)!);
        } else {
          finalParts.push(token);
        }
      });

      const finalResult = finalParts.join('');
      setTranslatedText(finalResult);
      setFetchType(usedCloud ? (localCache.size > missingWords.length ? 'hybrid' : 'cloud') : 'local');

      await db.saveTranslation({
        sourceText: input,
        translatedText: finalResult,
        sourceLang: currentSource,
        targetLang: targetLang,
        timestamp: Date.now()
      });
      
      await loadHistory();
    } catch (error) {
      console.error("Translation error:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClear = () => {
    setSourceText('');
    setTranslatedText('');
    setFetchType(null);
    setDetectedLang(null);
  };

  const handleSpeak = async (text: string, lang: string) => {
    if (!text) return;
    try {
      await speakText(text, lang);
    } catch (error) {
      console.error("Speech error:", error);
    }
  };

  const swapLanguages = () => {
    if (sourceLang === 'auto') return;
    const prevSource = sourceLang;
    setSourceLang(targetLang);
    setTargetLang(prevSource);
    
    const prevText = sourceText;
    setSourceText(translatedText);
    setTranslatedText(prevText);
    setDetectedLang(null);
  };

  const getLanguageName = (code: string) => {
    const lang = SUPPORTED_LANGUAGES.find(l => l.code === code);
    return lang ? `${lang.flag} ${lang.name}` : code.toUpperCase();
  };

  if (!isStarted) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-between p-10 text-center">
        <div className="flex-1 flex flex-col items-center justify-center space-y-8 animate-slide-up">
          <div className="relative">
            <div className="bg-blue-600 p-8 rounded-[3rem] text-white shadow-2xl shadow-blue-200">
              <Languages size={80} />
            </div>
            <div className="absolute -top-4 -right-4 bg-amber-400 text-white p-3 rounded-full shadow-lg">
              <Sparkles size={28} />
            </div>
          </div>
          <div className="space-y-4">
            <h1 className="text-6xl font-black tracking-tighter text-slate-900">
              LinguoSync
            </h1>
            <p className="text-slate-500 font-medium text-xl px-4 max-w-sm">
              Traductor inteligente con memoria local y voz ultra realista.
            </p>
          </div>
        </div>

        <div className="w-full max-w-sm space-y-6 pb-12">
          <button 
            onClick={() => setIsStarted(true)}
            className="w-full bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold py-6 rounded-[2rem] shadow-xl shadow-blue-100 transition-all flex items-center justify-center gap-4 text-2xl"
          >
            Comenzar <ArrowRight size={32} />
          </button>
          
          {showInstallBadge && (
            <button 
              onClick={handleInstall}
              className="w-full bg-white text-blue-600 border-2 border-blue-50 font-bold py-5 rounded-[1.5rem] transition-all flex items-center justify-center gap-3 shadow-sm active:bg-blue-50"
            >
              <Download size={22} /> Instalar en el celular
            </button>
          )}

          <div className="pt-10 flex flex-col items-center gap-2">
            <p className="text-[10px] font-black uppercase tracking-[0.4em] text-slate-300">Power by Gemini 2.5</p>
            <p className="text-sm font-black text-slate-800">Freddy J. Rodriguez Sierra</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white/90 backdrop-blur-2xl border-b sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3" onClick={() => setIsStarted(false)}>
            <div className="bg-blue-600 p-2 rounded-xl text-white shadow-lg">
              <Languages size={24} />
            </div>
            <h1 className="text-xl font-black tracking-tight">LinguoSync</h1>
          </div>
          <button onClick={() => db.clearHistory().then(loadHistory)} className="text-slate-200 hover:text-red-500 p-2 transition-colors">
            <Trash2 size={26} />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-5 space-y-6 pb-28">
        <div className="bg-white p-1 rounded-3xl shadow-sm border border-slate-100 flex items-center gap-1">
          <select 
            value={sourceLang}
            onChange={(e) => setSourceLang(e.target.value)}
            className="flex-1 bg-transparent border-none py-5 px-4 text-sm font-black focus:ring-0 outline-none appearance-none text-center"
          >
            {SUPPORTED_LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.flag} {lang.name}</option>
            ))}
          </select>
          <button onClick={swapLanguages} className="p-4 text-blue-600 active:rotate-180 transition-transform duration-500"><ArrowRightLeft size={22} /></button>
          <select 
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="flex-1 bg-transparent border-none py-5 px-4 text-sm font-black focus:ring-0 outline-none appearance-none text-center"
          >
            {SUPPORTED_LANGUAGES.filter(l => l.code !== 'auto').map(lang => (
              <option key={lang.code} value={lang.code}>{lang.flag} {lang.name}</option>
            ))}
          </select>
        </div>

        <div className="bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/40 border border-slate-100 overflow-hidden flex flex-col group">
          <div className="p-6 border-b border-slate-50 flex items-center justify-between bg-slate-50/20">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">Entrada</span>
              {detectedLang && <span className="text-[10px] bg-blue-600 text-white font-bold px-3 py-1 rounded-full shadow-sm">{getLanguageName(detectedLang)}</span>}
            </div>
            <div className="flex gap-4">
              <button onClick={handleClear} className="p-2 text-slate-200 hover:text-slate-400"><Eraser size={22} /></button>
              <button onClick={toggleListening} className={`p-4 rounded-2xl transition-all ${isListening ? 'bg-red-500 text-white shadow-xl shadow-red-200 animate-pulse' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>
                {isListening ? <MicOff size={24} /> : <Mic size={24} />}
              </button>
            </div>
          </div>
          <textarea
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder={isListening ? "Habla ahora..." : "Escribe o pega texto aquí..."}
            className="w-full p-8 text-2xl min-h-[200px] resize-none outline-none text-slate-800 placeholder:text-slate-200 font-bold leading-tight"
          />
          <div className="p-6 bg-slate-50/10 flex justify-end">
             <button 
              onClick={handleTranslate} 
              disabled={isLoading || !sourceText.trim()} 
              className="bg-blue-600 hover:bg-blue-700 active:scale-95 text-white px-12 py-5 rounded-[2rem] font-black shadow-2xl shadow-blue-200 flex items-center gap-4 disabled:opacity-50 transition-all text-xl"
            >
              {isLoading ? 'TRADUCIENDO...' : 'TRADUCIR'} <ArrowRight size={26} />
            </button>
          </div>
        </div>

        <div className="bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/40 border border-slate-100 overflow-hidden flex flex-col">
          <div className="p-6 border-b border-slate-50 flex items-center justify-between bg-slate-50/20">
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">Resultado</span>
              {fetchType && (
                <span className={`text-[10px] px-3 py-1.5 rounded-full font-black flex items-center gap-2 shadow-sm ${fetchType === 'local' ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'}`}>
                  {fetchType === 'local' ? <Database size={12} /> : <Cloud size={12} />}
                  {fetchType === 'local' ? 'DATABASE LOCAL' : fetchType === 'hybrid' ? 'HÍBRIDO' : 'AI ONLINE'}
                </span>
              )}
            </div>
            <div className="flex gap-3">
              <button onClick={() => { navigator.clipboard.writeText(translatedText); setIsCopied(true); setTimeout(()=>setIsCopied(false),2000); }} className="p-3 text-slate-300 hover:text-slate-600">{isCopied ? <Check size={24} className="text-emerald-500" /> : <Copy size={24} />}</button>
              <button onClick={() => handleSpeak(translatedText, targetLang)} disabled={!translatedText} className="p-3 text-blue-600 disabled:opacity-20 hover:scale-110 active:scale-90 transition-all"><Volume2 size={32} /></button>
            </div>
          </div>
          <div className="p-10 text-3xl text-slate-900 font-black min-h-[160px] bg-slate-50/5 whitespace-pre-wrap leading-tight tracking-tight">
            {isLoading ? (
              <div className="space-y-4 opacity-10">
                <div className="h-6 bg-slate-400 rounded-full w-full animate-pulse"></div>
                <div className="h-6 bg-slate-400 rounded-full w-2/3 animate-pulse"></div>
              </div>
            ) : translatedText || <span className="text-slate-100 font-black italic tracking-tighter">Traducción lista</span>}
          </div>
        </div>

        <div className="space-y-5">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-xs font-black uppercase tracking-[0.4em] text-slate-400 flex items-center gap-3"><History size={20} className="text-blue-500"/> HISTORIAL RECIENTE</h2>
          </div>
          <div className="flex gap-5 overflow-x-auto px-1 pb-10 no-scrollbar snap-x">
            {history.map((record) => (
              <div 
                key={record.id} 
                className="flex-shrink-0 w-[85%] md:w-96 bg-white p-7 rounded-[2.5rem] border border-slate-50 shadow-lg shadow-slate-100 active:bg-slate-50 active:scale-[0.98] transition-all snap-center cursor-pointer"
                onClick={() => { setSourceText(record.sourceText); setTranslatedText(record.translatedText); setSourceLang(record.sourceLang); setTargetLang(record.targetLang); setFetchType('local'); window.scrollTo({top: 0, behavior: 'smooth'}); }}
              >
                <div className="flex justify-between items-center mb-5">
                  <span className="text-[10px] font-black text-blue-600 bg-blue-50 px-4 py-1.5 rounded-xl uppercase tracking-widest">{record.sourceLang} → {record.targetLang}</span>
                  <div className="bg-slate-50 p-2 rounded-full text-slate-300" onClick={(e)=>{e.stopPropagation(); handleSpeak(record.translatedText, record.targetLang);}}>
                    <Volume2 size={16} />
                  </div>
                </div>
                <p className="text-lg font-bold text-slate-800 line-clamp-2 mb-2">{record.sourceText}</p>
                <p className="text-lg font-medium text-slate-400 line-clamp-2">{record.translatedText}</p>
              </div>
            ))}
            {history.length === 0 && (
              <div className="w-full text-center p-16 border-4 border-dashed border-slate-100 rounded-[3rem] text-slate-200 font-black text-lg">
                SIN TRADUCCIONES AÚN
              </div>
            )}
          </div>
        </div>

        <div className="bg-blue-600 rounded-[2rem] p-8 text-white flex items-center gap-6 shadow-2xl shadow-blue-200">
           <div className="bg-white/20 p-4 rounded-2xl">
             <Info size={32} />
           </div>
           <div>
             <h3 className="text-lg font-black uppercase tracking-wider">Memoria Híbrida</h3>
             <p className="text-blue-100 font-medium text-sm leading-relaxed">
               Las palabras conocidas se cargan desde tu base de datos local (SQLite) para ahorrar datos y ser instantáneas.
             </p>
           </div>
        </div>
      </main>

      <footer className="p-12 text-center bg-white border-t border-slate-50">
        <p className="text-[10px] font-black uppercase tracking-[0.6em] text-slate-200 mb-3">DESARROLLADO POR</p>
        <p className="text-2xl font-black text-slate-800">Freddy J. Rodriguez Sierra</p>
        <p className="text-[10px] font-bold text-blue-600 mt-4 tracking-widest">LINGUOSYNC AI CORE • 2025</p>
      </footer>
    </div>
  );
};

export default App;
