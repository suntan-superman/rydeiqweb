import React from 'react';
import { createRoot } from 'react-dom/client';
import MedicalRideCalendar from '../../src/components/medical/MedicalRideCalendar';
import '../../src/styles/syncfusion.css';
const user = { uid: 'sfqa-fixture-org', role: 'super_admin' };
createRoot(document.getElementById('root')).render(<MedicalRideCalendar user={user} />);

