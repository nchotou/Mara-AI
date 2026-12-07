import { Link } from 'react-router';
import { DEFAULT_PERSONA_ID, getPersona } from '../../shared/personas.ts';
import { Icon } from '../components/Icon.tsx';
import { useTitle } from '../hooks/useTitle.ts';
import { paths } from '../lib/routes.ts';

/** Where a link lands when its conversation is private, deleted, or never existed. */
export function UnsharedPage() {
  useTitle('Not shared');
  const persona = getPersona(DEFAULT_PERSONA_ID);

  return (
    <div className="page--narrow page--centered">
      <p className="eyebrow">Private conversation</p>
      <h1 className="display display--medium">This conversation hasn’t been shared.</h1>
      <p className="lede">
        Its owner has kept it private, or it has been deleted. Tandem gives the same answer either way, so a link never reveals whether a conversation
        exists.
      </p>
      <p>
        Is it yours? Tandem has no accounts: a conversation belongs to the browser that started it. Open this link in that browser, or turn on sharing
        there to read it here.
      </p>
      <div className="button-row">
        <Link className="button button--primary" to={paths.home}>
          Talk to {persona.name}
          <Icon name="arrow" size={18} />
        </Link>
        <Link className="button button--quiet" to={paths.conversations}>
          See my conversations
        </Link>
      </div>
    </div>
  );
}
