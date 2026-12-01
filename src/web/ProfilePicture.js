import React, { useRef, useState } from "react";

async function thumbnail(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error("Choose a JPEG, PNG or WebP up to 5 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 320;
    const ctx = canvas.getContext("2d"),
      side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 320, 320);
    ctx.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      320,
      320,
    );
    return canvas.toDataURL("image/jpeg", 0.78);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export default function ProfilePicture({ service, photo, onSaved, onDirty }) {
  const [preview, setPreview] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const input = useRef(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await service.call({
            op: "accountPhoto",
            image: preview.split(",")[1],
          });
          onDirty(false);
          onSaved(preview);
          setPreview("");
          input.current.value = "";
          setMessage("Profile picture saved.");
        } catch {
          setMessage("Picture could not be saved. Please retry.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {(preview || photo) && (
        <img
          src={preview || photo}
          alt="Profile"
          width="80"
          height="80"
          style={{ objectFit: "cover", borderRadius: "50%" }}
        />
      )}
      <label>
        Profile picture
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            setBusy(true);
            try {
              setPreview(await thumbnail(file));
              onDirty(true);
              setMessage("");
            } catch (error) {
              setMessage(error.message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {preview && <button disabled={busy}>Save picture</button>}
      <small> JPEG, PNG or WebP · up to 5 MB</small>
      <p role="status">{message}</p>
    </form>
  );
}
