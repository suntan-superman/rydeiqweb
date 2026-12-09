import React from 'react';

export default function StablePlacesInput({ value = '', onChange, placeholder, label, id, required }) {
  return (
    <label htmlFor={id}>
      {label}{required ? ' *' : ''}
      <input id={id} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    </label>
  );
}
