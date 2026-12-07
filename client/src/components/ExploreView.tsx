import { useApp } from '../context';
import { IconSparkle } from './icons';

const CONTENT: Record<'tr' | 'de' | 'en', { title: string; items: { name: string; prompt: string }[] }[]> = {
  en: [
    {
      title: 'Writing',
      items: [
        { name: 'Professional email', prompt: 'Write a short, polite professional email to reschedule a meeting.' },
        { name: 'Rewrite clearly', prompt: 'Rewrite the following text in clear, simple English: ' },
        { name: 'Social post', prompt: 'Write a short social media post announcing a new product launch.' },
      ],
    },
    {
      title: 'Coding',
      items: [
        { name: 'Explain code', prompt: 'Explain what this code does, step by step: ' },
        { name: 'Fix a bug', prompt: 'Find the bug in this code and explain the fix: ' },
        { name: 'Build a plan', prompt: 'Give me a step-by-step plan to build a small REST API with Node.js.' },
      ],
    },
    {
      title: 'Study',
      items: [
        { name: 'Study plan', prompt: 'Create a 7-day study plan for a beginner learning Python.' },
        { name: 'Summarize notes', prompt: 'Summarize these notes into 5 bullet points and a short quiz: ' },
        { name: 'Explain simply', prompt: 'Explain photosynthesis to a 10-year-old in simple words.' },
      ],
    },
    {
      title: 'Business',
      items: [
        { name: 'Meeting notes', prompt: 'Turn these meeting notes into decisions, owners and next steps: ' },
        { name: 'Pricing idea', prompt: 'Suggest three pricing models for a small SaaS product.' },
        { name: 'Job description', prompt: 'Write a job description for a junior frontend developer.' },
      ],
    },
    {
      title: 'Creative',
      items: [
        { name: 'Story opening', prompt: 'Write an opening paragraph for a mystery story set in Istanbul.' },
        { name: 'Image idea', prompt: 'Generate an image: a quiet lighthouse at sunrise, soft light, minimal style.' },
        { name: 'Music idea', prompt: 'Create a calm ambient music loop for focused work.' },
      ],
    },
    {
      title: 'Everyday',
      items: [
        { name: 'Travel plan', prompt: 'Plan a 3-day city trip with a small budget.' },
        { name: 'Recipe', prompt: 'Give me a quick dinner recipe with chicken and rice.' },
        { name: 'Translate', prompt: 'Translate the following text into German: ' },
      ],
    },
  ],
  tr: [
    {
      title: 'Yazma',
      items: [
        { name: 'Profesyonel e-posta', prompt: 'Bir toplantıyı ertelemek için kısa ve kibar bir e-posta yaz.' },
        { name: 'Sadeleştir', prompt: 'Şu metni sade ve anlaşılır Türkçe ile yeniden yaz: ' },
        { name: 'Sosyal medya', prompt: 'Yeni bir ürün lansmanı için kısa bir sosyal medya paylaşımı yaz.' },
      ],
    },
    {
      title: 'Kodlama',
      items: [
        { name: 'Kodu açıkla', prompt: 'Bu kodun ne yaptığını adım adım açıkla: ' },
        { name: 'Hata bul', prompt: 'Bu koddaki hatayı bul ve çözümünü açıkla: ' },
        { name: 'Plan çıkar', prompt: 'Node.js ile küçük bir REST API yapmak için adım adım plan ver.' },
      ],
    },
    {
      title: 'Ders',
      items: [
        { name: 'Çalışma planı', prompt: 'Python öğrenmeye başlayan biri için 7 günlük çalışma planı hazırla.' },
        { name: 'Not özetle', prompt: 'Şu notları 5 maddeye ve kısa bir teste indir: ' },
        { name: 'Basit anlat', prompt: 'Fotosentezi 10 yaşındaki bir çocuğa basitçe anlat.' },
      ],
    },
    {
      title: 'İş',
      items: [
        { name: 'Toplantı notu', prompt: 'Bu toplantı notlarını kararlar, sorumlular ve sonraki adımlara çevir: ' },
        { name: 'Fiyatlandırma', prompt: 'Küçük bir SaaS ürünü için üç fiyatlandırma modeli öner.' },
        { name: 'İş ilanı', prompt: 'Junior frontend geliştirici için iş ilanı yaz.' },
      ],
    },
    {
      title: 'Yaratıcı',
      items: [
        { name: 'Hikâye girişi', prompt: 'İstanbul’da geçen bir polisiye hikâye için açılış paragrafı yaz.' },
        { name: 'Görsel fikri', prompt: 'Görsel oluştur: gün doğumunda sakin bir deniz feneri, yumuşak ışık, sade stil.' },
        { name: 'Müzik fikri', prompt: 'Odaklanmak için sakin bir ambient müzik döngüsü oluştur.' },
      ],
    },
    {
      title: 'Günlük',
      items: [
        { name: 'Seyahat planı', prompt: 'Küçük bütçeyle 3 günlük bir şehir gezisi planla.' },
        { name: 'Tarif', prompt: 'Tavuklu pilav için hızlı bir akşam yemeği tarifi ver.' },
        { name: 'Çeviri', prompt: 'Şu metni Almancaya çevir: ' },
      ],
    },
  ],
  de: [
    {
      title: 'Schreiben',
      items: [
        { name: 'Geschäftliche E-Mail', prompt: 'Schreibe eine kurze, höfliche E-Mail, um einen Termin zu verschieben.' },
        { name: 'Klarer formulieren', prompt: 'Formuliere den folgenden Text in klarem, einfachem Deutsch: ' },
        { name: 'Social-Media-Beitrag', prompt: 'Schreibe einen kurzen Social-Media-Beitrag für einen Produktstart.' },
      ],
    },
    {
      title: 'Programmieren',
      items: [
        { name: 'Code erklären', prompt: 'Erkläre Schritt für Schritt, was dieser Code macht: ' },
        { name: 'Fehler finden', prompt: 'Finde den Fehler in diesem Code und erkläre die Lösung: ' },
        { name: 'Plan erstellen', prompt: 'Gib mir einen Schritt-für-Schritt-Plan für eine kleine REST-API mit Node.js.' },
      ],
    },
    {
      title: 'Lernen',
      items: [
        { name: 'Lernplan', prompt: 'Erstelle einen 7-Tage-Lernplan für Python-Anfänger.' },
        { name: 'Notizen zusammenfassen', prompt: 'Fasse diese Notizen in 5 Punkten und einem kurzen Quiz zusammen: ' },
        { name: 'Einfach erklären', prompt: 'Erkläre Photosynthese einem 10-jährigen Kind einfach.' },
      ],
    },
    {
      title: 'Business',
      items: [
        { name: 'Meeting-Notizen', prompt: 'Wandle diese Meeting-Notizen in Entscheidungen, Zuständigkeiten und nächste Schritte um: ' },
        { name: 'Preismodell', prompt: 'Schlage drei Preismodelle für ein kleines SaaS-Produkt vor.' },
        { name: 'Stellenanzeige', prompt: 'Schreibe eine Stellenanzeige für einen Junior-Frontend-Entwickler.' },
      ],
    },
    {
      title: 'Kreativ',
      items: [
        { name: 'Story-Anfang', prompt: 'Schreibe einen ersten Absatz für eine Kriminalgeschichte in Istanbul.' },
        { name: 'Bildidee', prompt: 'Erstelle ein Bild: ein ruhiger Leuchtturm bei Sonnenaufgang, weiches Licht, minimalistisch.' },
        { name: 'Musikidee', prompt: 'Erstelle eine ruhige Ambient-Musikschleife zum Fokussieren.' },
      ],
    },
    {
      title: 'Alltag',
      items: [
        { name: 'Reiseplan', prompt: 'Plane eine 3-tägige Städtereise mit kleinem Budget.' },
        { name: 'Rezept', prompt: 'Gib mir ein schnelles Abendessen-Rezept mit Hähnchen und Reis.' },
        { name: 'Übersetzen', prompt: 'Übersetze den folgenden Text ins Englische: ' },
      ],
    },
  ],
};

export default function ExploreView() {
  const app = useApp();
  const { t } = app;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('explore.title')}</h1>
          <p className="page-sub">{t('explore.sub')}</p>
        </div>
      </div>

      {CONTENT[app.uiLang].map((category) => (
        <section key={category.title} className="explore-section">
          <h2 className="category-title">{category.title}</h2>
          <div className="grid-cards">
            {category.items.map((item) => (
              <article key={item.name} className="tile prompt-card">
                <div className="tile-head">
                  <span className="tile-title">{item.name}</span>
                  <IconSparkle size={14} />
                </div>
                <p className="tile-sub">{item.prompt}</p>
                <div className="tile-actions">
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      app.startPrompt(item.prompt);
                      app.go('chat');
                    }}
                  >
                    {t('explore.use')}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
