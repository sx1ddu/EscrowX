import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router-dom';
import Loader from '../common/Loader.jsx';

const RoleRoute = ({ children, roles }) => {
  const { user, sessionStatus } = useSelector((state) => state.session);
  const location = useLocation();

  if (sessionStatus === 'booting') {
    return <Loader fullPage text="Verifying session authorization..." />;
  }

  if (sessionStatus !== 'authenticated' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default RoleRoute;
