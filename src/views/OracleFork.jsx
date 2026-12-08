import { useRouter } from '../contexts/RouterContext';
import { OracleQuotaBadge } from '../components/OracleQuotaBadge';
import { useT, useTNode } from '../contexts/I18nContext';
import Breadcrumb from '../components/Breadcrumb';

export default function OracleFork() {
  const { go } = useRouter();
  const t = useT();
  const tNode = useTNode();

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('nav.dashboard')}</button> },
          { key: 'oracle', node: t('oracle.forkEyebrow') },
        ]}
      />
      <div className="page-head">
        <h1 className="page-head__title">{tNode('oracle.forkPageTitle')}</h1>
        <p className="page-head__lead">
          {t('oracle.forkSubtitle')}
          {' '}<OracleQuotaBadge />
        </p>
      </div>
      <div className="oracle-fork-grid">
        <button className="oracle-fork-card" onClick={() => go('oracle-categories')}>
          <h2 className="oracle-fork-card__label">{tNode('oracle.forkByGenres')}</h2>
          <p className="oracle-fork-card__sub">{t('oracle.forkByGenresDesc')}</p>
        </button>
        <button className="oracle-fork-card" onClick={() => go('oracle-similar')}>
          <h2 className="oracle-fork-card__label">{tNode('oracle.forkBySimilar')}</h2>
          <p className="oracle-fork-card__sub">{t('oracle.forkBySimilarDesc')}</p>
        </button>
        <button className="oracle-fork-card" onClick={() => go('oracle-ask')}>
          <h2 className="oracle-fork-card__label">{tNode('oracle.forkByAsk')}</h2>
          <p className="oracle-fork-card__sub">{t('oracle.forkByAskDesc')}</p>
        </button>
      </div>
    </>
  );
}
