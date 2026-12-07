import { Link } from 'react-router';
import { useTitle } from '../hooks/useTitle.ts';
import { paths } from '../lib/routes.ts';

export function NotFoundPage() {
  useTitle('Page not found');
  return (
    <div className="page--narrow page--centered">
      <p className="eyebrow">404</p>
      <h1 className="display display--medium">There’s nothing at this address.</h1>
      <p className="lede">The link may be mistyped, or the page may have moved.</p>
      <div className="button-row">
        <Link className="button button--primary" to={paths.home}>
          Back to Tandem
        </Link>
      </div>
    </div>
  );
}
